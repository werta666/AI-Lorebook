package agent

import (
	"context"
	"encoding/json"
	"fmt"
	"sync"

	"storyforge/backend/internal/model"
	"storyforge/backend/internal/store"
)

type AutopilotManager struct {
	store      *store.Store
	orch       *Orchestrator
	mu         sync.Mutex
	cancels    map[string]context.CancelFunc
	previews   map[string]string
	thinkChars map[string]int
	hasDelta   map[string]bool
}

func NewAutopilotManager(s *store.Store, o *Orchestrator) *AutopilotManager {
	_ = s.MarkStaleAutopilotJobsPaused(context.Background())
	return &AutopilotManager{
		store:      s,
		orch:       o,
		cancels:    make(map[string]context.CancelFunc),
		previews:   make(map[string]string),
		thinkChars: make(map[string]int),
		hasDelta:   make(map[string]bool),
	}
}

func (m *AutopilotManager) Start(ctx context.Context, projectID string, req AutopilotRequest) (model.AutopilotJob, error) {
	if len(req.ChapterIDs) == 0 && req.TargetCount <= 0 {
		return model.AutopilotJob{}, fmt.Errorf("请至少选择一个待连写章节或设置目标章数")
	}
	jobs, err := m.store.ListAutopilotJobs(ctx, projectID, 10)
	if err != nil {
		return model.AutopilotJob{}, err
	}
	for _, j := range jobs {
		if j.Status == "running" {
			return model.AutopilotJob{}, fmt.Errorf("该项目已有运行中的后台连写任务")
		}
	}

	total := len(req.ChapterIDs)
	if req.TargetCount > total {
		total = req.TargetCount
	}
	reqBytes, _ := json.Marshal(req)
	job, err := m.store.CreateAutopilotJob(ctx, model.AutopilotJob{
		ProjectID:   projectID,
		Status:      "running",
		RequestJSON: string(reqBytes),
		Total:       total,
		Logs:        []string{fmt.Sprintf("已启动后台连写任务（共 %d 章）", total)},
	})
	if err != nil {
		return model.AutopilotJob{}, err
	}
	m.launch(job, req)
	return job, nil
}

func (m *AutopilotManager) Resume(ctx context.Context, jobID string) (model.AutopilotJob, error) {
	job, err := m.store.GetAutopilotJob(ctx, jobID)
	if err != nil {
		return model.AutopilotJob{}, err
	}
	if job.Status == "running" {
		return job, nil
	}
	if job.Status == "completed" {
		return model.AutopilotJob{}, fmt.Errorf("任务已完成，无需续跑")
	}

	var req AutopilotRequest
	if err := json.Unmarshal([]byte(job.RequestJSON), &req); err != nil {
		return model.AutopilotJob{}, fmt.Errorf("解析原任务配置失败: %w", err)
	}
	req.SkipChapterIDs = append([]string{}, job.CompletedIDs...)

	doneSet := map[string]bool{}
	for _, id := range job.CompletedIDs {
		doneSet[id] = true
	}
	resumeCh := job.PausedChapterID
	if resumeCh == "" {
		resumeCh = job.CurrentChapterID
	}
	if resumeCh != "" && !doneSet[resumeCh] {
		exists := false
		for _, id := range req.ChapterIDs {
			if id == resumeCh {
				exists = true
				break
			}
		}
		if !exists {
			req.ChapterIDs = append([]string{resumeCh}, req.ChapterIDs...)
		}
	}

	job.Status = "running"
	job.PausedChapterID = ""
	job.PauseReason = ""
	job.ErrorMessage = ""
	job.Logs = appendJobLog(job.Logs, fmt.Sprintf("已从第 %d/%d 章断点续跑", job.Completed, job.Total))
	if err := m.store.UpdateAutopilotJob(ctx, job); err != nil {
		return model.AutopilotJob{}, err
	}
	m.launch(job, req)
	return job, nil
}

func (m *AutopilotManager) Cancel(ctx context.Context, jobID string) (model.AutopilotJob, error) {
	m.mu.Lock()
	cancel := m.cancels[jobID]
	m.mu.Unlock()
	if cancel != nil {
		cancel()
	}

	job, err := m.store.GetAutopilotJob(ctx, jobID)
	if err != nil {
		return model.AutopilotJob{}, err
	}
	if job.Status == "running" {
		job.Status = "cancelled"
		job.CurrentStage = ""
		job.Logs = appendJobLog(job.Logs, "任务已手动中止")
		_ = m.store.UpdateAutopilotJob(ctx, job)
	}
	return job, nil
}

func (m *AutopilotManager) List(ctx context.Context, projectID string) ([]model.AutopilotJob, error) {
	jobs, err := m.store.ListAutopilotJobs(ctx, projectID, 10)
	if err != nil {
		return nil, err
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	for i := range jobs {
		if jobs[i].Status == "running" {
			jobs[i].LivePreview = m.previews[jobs[i].ID]
		}
	}
	return jobs, nil
}

func (m *AutopilotManager) launch(job model.AutopilotJob, req AutopilotRequest) {
	runCtx, cancel := context.WithCancel(context.Background())
	m.mu.Lock()
	m.cancels[job.ID] = cancel
	m.previews[job.ID] = ""
	m.thinkChars[job.ID] = 0
	m.hasDelta[job.ID] = false
	m.mu.Unlock()

	go func() {
		defer func() {
			cancel()
			m.mu.Lock()
			delete(m.cancels, job.ID)
			delete(m.previews, job.ID)
			delete(m.thinkChars, job.ID)
			delete(m.hasDelta, job.ID)
			m.mu.Unlock()
		}()

		cur := job
		doneSet := map[string]bool{}
		for _, id := range cur.CompletedIDs {
			doneSet[id] = true
		}

		summary, err := m.orch.RunAutopilot(runCtx, cur.ProjectID, req, AutopilotHooks{
			OnEvent: func(event string, payload any) {
				switch event {
				case "thinking":
					if p, ok := payload.(map[string]string); ok {
						m.mu.Lock()
						m.thinkChars[cur.ID] += len([]rune(p["text"]))
						if !m.hasDelta[cur.ID] {
							m.previews[cur.ID] = fmt.Sprintf("%s（已推演 %d 字）...", stageHint(cur.CurrentStage), m.thinkChars[cur.ID])
						}
						m.mu.Unlock()
					}
				case "delta":
					if p, ok := payload.(map[string]string); ok {
						m.mu.Lock()
						if !m.hasDelta[cur.ID] {
							m.hasDelta[cur.ID] = true
							m.previews[cur.ID] = ""
						}
						m.previews[cur.ID] = tailRunes(m.previews[cur.ID]+p["text"], 4000)
						m.mu.Unlock()
					}
				case "step":
					if p, ok := payload.(map[string]any); ok {
						stage, _ := p["stage"].(string)
						m.mu.Lock()
						m.thinkChars[cur.ID] = 0
						m.hasDelta[cur.ID] = false
						m.previews[cur.ID] = stageHint(stage) + "..."
						m.mu.Unlock()
						cur.CurrentChapterID, _ = p["chapter_id"].(string)
						if n, ok := p["chapter_number"].(int); ok {
							cur.CurrentChapterNumber = n
						}
						cur.CurrentStage = stage
						_ = m.store.UpdateAutopilotJob(context.Background(), cur)
					}
				case "volume_rolled":
					if p, ok := payload.(map[string]any); ok {
						title, _ := p["new_volume_title"].(string)
						cur.Logs = appendJobLog(cur.Logs, fmt.Sprintf("自动滚卷：已总结前卷并开启《%s》", title))
						_ = m.store.UpdateAutopilotJob(context.Background(), cur)
					}
				case "chapter_done":
					if p, ok := payload.(map[string]any); ok {
						cid, _ := p["chapter_id"].(string)
						num, _ := p["chapter_number"].(int)
						title, _ := p["title"].(string)
						if cid != "" && !doneSet[cid] {
							doneSet[cid] = true
							cur.CompletedIDs = append(cur.CompletedIDs, cid)
						}
						cur.Completed = len(cur.CompletedIDs)
						cur.Logs = appendJobLog(cur.Logs, fmt.Sprintf("第%d章《%s》已完成 (%d/%d)", num, title, cur.Completed, cur.Total))
						_ = m.store.UpdateAutopilotJob(context.Background(), cur)
					}
				case "heal_residual":
					if p, ok := payload.(map[string]any); ok {
						msg, _ := p["reason"].(string)
						cur.Logs = appendJobLog(cur.Logs, msg)
						_ = m.store.UpdateAutopilotJob(context.Background(), cur)
					}
				case "paused":
					if p, ok := payload.(map[string]any); ok {
						cur.Status = "paused"
						cur.PausedChapterID, _ = p["chapter_id"].(string)
						cur.PauseReason, _ = p["reason"].(string)
						cur.Logs = appendJobLog(cur.Logs, cur.PauseReason)
						_ = m.store.UpdateAutopilotJob(context.Background(), cur)
					}
				}
			},
		})

		if runCtx.Err() == context.Canceled {
			cur.Status = "cancelled"
			cur.CurrentStage = ""
			cur.Logs = appendJobLog(cur.Logs, "任务已手动中止")
		} else if err != nil {
			cur.Status = "failed"
			cur.CurrentStage = ""
			cur.ErrorMessage = err.Error()
			cur.Logs = appendJobLog(cur.Logs, "失败："+err.Error())
		} else if summary.Paused {
			cur.Status = "paused"
			cur.CurrentStage = ""
			cur.PausedChapterID = summary.PausedChapterID
			cur.PauseReason = summary.PauseReason
		} else {
			cur.Status = "completed"
			cur.CurrentStage = ""
			if summary.Completed > cur.Completed {
				cur.Completed = summary.Completed
			}
			cur.Logs = appendJobLog(cur.Logs, fmt.Sprintf("后台连写完成：%d/%d 章", cur.Completed, cur.Total))
		}
		_ = m.store.UpdateAutopilotJob(context.Background(), cur)
	}()
}

func appendJobLog(logs []string, line string) []string {
	logs = append(logs, line)
	if len(logs) > 40 {
		logs = logs[len(logs)-40:]
	}
	return logs
}

func stageHint(stage string) string {
	switch stage {
	case "plan":
		return "正在规划本章节拍"
	case "write":
		return "正在流式写作"
	case "audit":
		return "正在高速审稿核查"
	case "revise":
		return "正在定点精修冲突"
	case "settle":
		return "正在结算并写入设定台账"
	default:
		return "正在推进"
	}
}
