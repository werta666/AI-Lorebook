package store

import (
	"context"

	"storyforge/backend/internal/model"
)

// SeedDemoProject creates a complete, self-contained demo novel (《青冥录（示例）》)
// with world rules, characters, items, skills, timeline events, plot hooks,
// explicit relations, 1 volume, 3 chapters (Ch.1 committed), and 1 live Walk session.
func (s *Store) SeedDemoProject(ctx context.Context) (model.Project, error) {
	proj, err := s.CreateProject(ctx, model.Project{
		Title:        "青冥录（示例）",
		Genre:        "东方仙侠悬疑",
		Tone:         "冷峻克制、宿命感",
		POV:          "第三人称有限",
		TargetWords:  3000,
		Prohibitions: "严禁无代价战力飙升；严禁配角降智送人头；严禁高频AI套话",
		StyleGuide:   "动作与器物细节驱动情绪，对话含潜台词与试探，景物白描冷冽简练。",
		Brief:        "外门执灯弟子沈砚在惊蛰夜发现师父魂灯未灭、青冥残玉异动，顺着灯油掺假与幽冥鬼市血契，一步步揭开青冥宗灵脉枯竭的十年旧案。",
	})
	if err != nil {
		return proj, err
	}

	// 1. World Rules
	r1, err := s.CreateWorldRule(ctx, model.WorldRule{
		ProjectID: proj.ID,
		Category:  "力量体系",
		Title:     "灵力守恒铁律",
		Content:   "凡施展功法与催动法器皆须付出灵力、寿元或气血代价，禁止零消耗跨阶碾压。",
		Priority:  1,
		Tags:      []string{"铁律", "灵力"},
	})
	if err != nil {
		return proj, err
	}
	r2, err := s.CreateWorldRule(ctx, model.WorldRule{
		ProjectID: proj.ID,
		Category:  "宗门规矩",
		Title:     "执灯阁夜禁",
		Content:   "子时三刻后执灯阁不得私入魂灯密室，私动长明灯油者按叛宗论处。",
		Priority:  1,
		Tags:      []string{"执灯阁", "魂灯"},
	})
	if err != nil {
		return proj, err
	}
	_, _ = s.CreateWorldRule(ctx, model.WorldRule{
		ProjectID: proj.ID,
		Category:  "势力规则",
		Title:     "幽冥鬼市铁规",
		Content:   "入鬼市者须覆面具，只认契据与灵石，严禁私斗，违者由鬼市算盘手逐出并记血契账。",
		Priority:  2,
		Tags:      []string{"鬼市", "血契"},
	})

	// 2. Characters
	shenYan, err := s.CreateCharacter(ctx, model.Character{
		ProjectID:   proj.ID,
		Name:        "沈砚",
		Aliases:     []string{"沈执灯", "外门师弟"},
		Role:        "protagonist",
		Faction:     "青冥宗外门·执灯阁",
		Personality: "寡言敏锐、记性极稳、习惯先摸清退路再落子",
		Motivation:  "查清师父沈青崖失踪真相，守住魂灯不灭",
		VoiceStyle:  "短句克制，较少情绪化反问，擅长拿物证说话",
		Status:      "alive",
		Location:    "幽冥鬼市山道",
		PowerLevel:  "炼气五层",
		Knowledge:   "已查实执灯阁三年灵油被掺凡俗松脂；确认师父魂灯仍连着某件法器。",
	})
	if err != nil {
		return proj, err
	}
	zhouXuan, _ := s.CreateCharacter(ctx, model.Character{
		ProjectID:   proj.ID,
		Name:        "周玄",
		Aliases:     []string{"周执事"},
		Role:        "antagonist",
		Faction:     "青冥宗戒律堂",
		Personality: "笑里藏刀、讲究规矩流程、擅借宗规压人",
		Motivation:  "销毁十年前封丹脚夫的账目线索",
		VoiceStyle:  "慢条斯理引经据典，话里带刺",
		Status:      "alive",
		Location:    "青冥宗戒律堂",
		PowerLevel:  "筑基初期",
	})
	xuanMing, _ := s.CreateCharacter(ctx, model.Character{
		ProjectID:   proj.ID,
		Name:        "玄溟真人",
		Aliases:     []string{"主峰长老"},
		Role:        "antagonist",
		Faction:     "青冥宗主峰",
		Personality: "城府极深、喜怒不形于色",
		Motivation:  "维持宗门灵脉表象并独吞上古残玉",
		VoiceStyle:  "简短威压，很少亲自解释",
		Status:      "alive",
		Location:    "青冥宗主峰",
		PowerLevel:  "金丹中期",
	})
	suQingLi, _ := s.CreateCharacter(ctx, model.Character{
		ProjectID:   proj.ID,
		Name:        "苏清璃",
		Aliases:     []string{"苏师姐"},
		Role:        "supporting",
		Faction:     "青冥宗内门剑阁",
		Personality: "外冷内明、重诺厌虚礼",
		Motivation:  "查明宗门近三年灵剑灵气衰败的根因",
		VoiceStyle:  "干脆利落，三言两语点中要害",
		Status:      "alive",
		Location:    "幽冥鬼市外街",
		PowerLevel:  "筑基中期",
	})
	luJiu, _ := s.CreateCharacter(ctx, model.Character{
		ProjectID:   proj.ID,
		Name:        "陆九",
		Aliases:     []string{"九爷", "鬼市掌柜"},
		Role:        "supporting",
		Faction:     "幽冥鬼市",
		Personality: "贪财却极其守信、怕惹麻烦却更怕坏行规",
		Motivation:  "靠旧物与情报换取三阶灵丹自保",
		VoiceStyle:  "算盘珠声不停，话锋总绕着价码与退路转",
		Status:      "alive",
		Location:    "幽冥鬼市南巷当铺",
		PowerLevel:  "炼气九层",
	})

	// 3. Items (consumable & durable)
	hanSuiDan, _ := s.CreateItem(ctx, model.Item{
		ProjectID:        proj.ID,
		Name:             "寒髓丹",
		Category:         "丹药",
		Grade:            "三阶灵丹",
		Description:      "一次性消耗灵丹，可压制阴煞反噬并换取鬼市顶级情报",
		OwnerCharacterID: shenYan.ID,
		Location:         "沈砚贴身木匣",
		Quantity:         2,
		Status:           "intact",
	})
	canYu, _ := s.CreateItem(ctx, model.Item{
		ProjectID:        proj.ID,
		Name:             "青冥残玉",
		Category:         "信物",
		Grade:            "残缺天阶",
		Description:      "持久随身信物，遇阴雨与灵脉残息会微颤发烫",
		OwnerCharacterID: shenYan.ID,
		Location:         "沈砚衣襟暗袋",
		Quantity:         1,
		Status:           "intact",
	})
	_, _ = s.CreateItem(ctx, model.Item{
		ProjectID:        proj.ID,
		Name:             "断霜剑",
		Category:         "法器",
		Grade:            "中品灵器",
		Description:      "苏清璃佩剑，剑身微裂却寒气不散",
		OwnerCharacterID: suQingLi.ID,
		Location:         "苏清璃佩带",
		Quantity:         1,
		Status:           "intact",
	})
	xueQiJuan, _ := s.CreateItem(ctx, model.Item{
		ProjectID:        proj.ID,
		Name:             "血契密卷",
		Category:         "契约卷轴",
		Grade:            "禁制物",
		Description:      "十年前寒髓丹买卖的残存血契，火漆上有缺角玄鸟印",
		OwnerCharacterID: luJiu.ID,
		Location:         "幽冥鬼市柜台暗格",
		Quantity:         1,
		Status:           "intact",
	})

	// 4. Skills
	_, _ = s.CreateSkill(ctx, model.Skill{
		ProjectID:        proj.ID,
		Name:             "青冥引气诀",
		Category:         "基础心法",
		OwnerCharacterID: shenYan.ID,
		Description:      "以极细灵息探查灯油、器物与阵纹残留",
		CostCooldown:     "持续消耗灵力，不可骤然爆发",
		Proficiency:      "纯熟",
	})
	_, _ = s.CreateSkill(ctx, model.Skill{
		ProjectID:        proj.ID,
		Name:             "听骨术",
		Category:         "鉴伪秘术",
		OwnerCharacterID: luJiu.ID,
		Description:      "搭腕探脉辨人来历与隐伤，鬼市验货绝技",
		CostCooldown:     "需近身触脉半息",
		Proficiency:      "炉火纯青",
	})
	_, _ = s.CreateSkill(ctx, model.Skill{
		ProjectID:        proj.ID,
		Name:             "断霜三叠",
		Category:         "剑诀",
		OwnerCharacterID: suQingLi.ID,
		Description:      "三剑连环叠霜封路，重守势与斩断退路",
		CostCooldown:     "连发三剑后须调息十息",
		Proficiency:      "大成",
	})

	// 5. Timeline Events
	ev1, _ := s.CreateTimelineEvent(ctx, model.TimelineEvent{
		ProjectID:    proj.ID,
		StoryTime:    "十年前霜降夜",
		SortOrder:    10,
		Title:        "血契封丹旧案",
		Description:  "有人以缺角玄鸟火漆密封十瓶寒髓丹，雇脚夫自剑冢后山废渠运出，脚夫次日横死。",
		Location:     "剑冢后山废渠",
		CharacterIDs: []string{luJiu.ID, zhouXuan.ID},
	})
	ev2, _ := s.CreateTimelineEvent(ctx, model.TimelineEvent{
		ProjectID:      proj.ID,
		StoryTime:      "三十九年惊蛰夜",
		SortOrder:      20,
		Title:          "执灯阁残玉异动",
		Description:    "沈砚检验魂灯灯油发现松脂掺假，胸前青冥残玉骤然发烫。",
		Location:       "青冥宗执灯阁",
		CharacterIDs:   []string{shenYan.ID, zhouXuan.ID},
		CausalParentID: ev1.ID,
	})
	_, _ = s.CreateTimelineEvent(ctx, model.TimelineEvent{
		ProjectID:      proj.ID,
		StoryTime:      "惊蛰后三日子夜",
		SortOrder:      30,
		Title:          "鬼市听骨验契",
		Description:    "沈砚携寒髓丹赴幽冥鬼市试探陆九，戒律堂暗哨已守在北街口。",
		Location:       "幽冥鬼市",
		CharacterIDs:   []string{shenYan.ID, luJiu.ID, suQingLi.ID},
		CausalParentID: ev2.ID,
	})

	// 6. Plot Hooks (4 stages)
	h1, _ := s.CreatePlotHook(ctx, model.PlotHook{
		ProjectID:             proj.ID,
		Title:                 "执灯阁灯油掺假案",
		Premise:               "外门执灯阁近三年灵油逐月被掺入凡俗松脂，引灵聚气效率减半。",
		PayoffTiming:          "immediate",
		Status:                "resolved",
		PlantedChapter:        1,
		ExpectedPayoffChapter: 1,
		ResolvedChapter:       1,
		RelatedEntities:       []string{shenYan.ID, zhouXuan.ID},
		Notes:                 "已确认掺假松脂用来掩盖旧灯芯异常",
	})
	h2, _ := s.CreatePlotHook(ctx, model.PlotHook{
		ProjectID:             proj.ID,
		Title:                 "魂灯微弱未灭之谜",
		Premise:               "师父沈青崖失踪一年半，魂灯灯芯却仍留一线青芒，证明残魂尚存某件法器内。",
		PayoffTiming:          "slow-burn",
		Status:                "advanced",
		PlantedChapter:        1,
		LastAdvancedChapter:   1,
		ExpectedPayoffChapter: 18,
		RelatedEntities:       []string{shenYan.ID, zhouXuan.ID},
		Notes:                 "周玄换掉旧灯芯，说明魂灯仍在牵连某件法器",
	})
	h3, _ := s.CreatePlotHook(ctx, model.PlotHook{
		ProjectID:             proj.ID,
		Title:                 "青冥残玉的另一半",
		Premise:               "半块残玉遇阴雨即烫，需找回另一半拼合才能开启剑冢最深处石碑。",
		PayoffTiming:          "mid-arc",
		Status:                "planted",
		PlantedChapter:        1,
		ExpectedPayoffChapter: 12,
		RelatedEntities:       []string{shenYan.ID, canYu.ID},
	})
	h4, _ := s.CreatePlotHook(ctx, model.PlotHook{
		ProjectID:             proj.ID,
		Title:                 "十年前血契买主印记",
		Premise:               "陆九手中血契密卷上有一枚缺角的玄鸟火漆，疑似指向主峰某位大人物。",
		PayoffTiming:          "near-term",
		Status:                "planted",
		PlantedChapter:        2,
		ExpectedPayoffChapter: 6,
		RelatedEntities:       []string{luJiu.ID, xuanMing.ID, xueQiJuan.ID},
	})

	// 7. Explicit Relations
	_, _ = s.CreateRelation(ctx, model.EntityRelation{ProjectID: proj.ID, SourceType: "character", SourceID: shenYan.ID, TargetType: "character", TargetID: xuanMing.ID, Label: "暗查真凶", Strength: 5, Notes: "怀疑其为主峰幕后推手"})
	_, _ = s.CreateRelation(ctx, model.EntityRelation{ProjectID: proj.ID, SourceType: "character", SourceID: shenYan.ID, TargetType: "character", TargetID: suQingLi.ID, Label: "暗中结盟", Strength: 4, Notes: "互换灵脉与戒律堂动向"})
	_, _ = s.CreateRelation(ctx, model.EntityRelation{ProjectID: proj.ID, SourceType: "character", SourceID: shenYan.ID, TargetType: "character", TargetID: luJiu.ID, Label: "利益交易", Strength: 3, Notes: "寒髓丹换血契拓印"})
	_, _ = s.CreateRelation(ctx, model.EntityRelation{ProjectID: proj.ID, SourceType: "character", SourceID: xuanMing.ID, TargetType: "character", TargetID: zhouXuan.ID, Label: "暗中指使", Strength: 5, Notes: "借戒律堂封锁旧案"})
	_, _ = s.CreateRelation(ctx, model.EntityRelation{ProjectID: proj.ID, SourceType: "character", SourceID: shenYan.ID, TargetType: "item", TargetID: canYu.ID, Label: "随身藏匿", Strength: 5})
	_, _ = s.CreateRelation(ctx, model.EntityRelation{ProjectID: proj.ID, SourceType: "character", SourceID: luJiu.ID, TargetType: "item", TargetID: xueQiJuan.ID, Label: "掌管密卷", Strength: 4})

	// 8. Volume & 3 Chapters
	vol, err := s.CreateVolume(ctx, model.Volume{
		ProjectID:          proj.ID,
		SortOrder:          1,
		Title:              "第一卷 · 幽冥残灯",
		Summary:            "从执灯阁灯油掺假案切入，沈砚查出师父魂灯牵连旧法器，夜入幽冥鬼市试探陆九，卷入宗门灵脉阴谋。",
		EndState:           "沈砚拿到缺角玄鸟火漆拓印，与苏清璃正式结盟",
		IrreversibleChange: "执灯阁旧档被毁，沈砚彻底脱离外门安全区",
	})
	if err != nil {
		return proj, err
	}

	ch1Draft := `惊蛰夜的雨下得极沉，顺着执灯阁翘角青瓦砸在阶前水洼里，溅起半寸冷雾。

沈砚没有急着去换灯芯，而是先蹲下身，指尖顺着青石板缝隙抹过一寸。潮湿，却不滑手——真正的灵油滴在石面上该凝成珠，眼前这滩水渍却散成一片浑浊的油花。

有人把下院库存的松脂油掺进了魂灯盏里。

屋梁阴影里，铜铃无风自响了半声。周玄负手站在门坎外，官袍下摆没沾半点泥星：“沈师弟，子时三刻已过，私翻旧档是戒律堂的忌讳。”

沈砚将那半截泡过灯油的旧灯芯收入袖底，胸口衣襟内，青冥残玉隔着单衣烫得像一块烧尽的炭。他缓缓吐出一口浊气，垂眼应道：“弟子只是照例验油。火候不到，明早主峰问责，外门担待不起。”`

	ch1, err := s.CreateChapter(ctx, model.Chapter{
		ProjectID:     proj.ID,
		VolumeID:      vol.ID,
		ChapterNumber: 1,
		Title:         "雨夜孤灯",
		Outline:       "沈砚在惊蛰夜验出魂灯灯油被掺松脂，与戒律堂周玄首次试探交锋，确认师父魂灯残芒仍在。",
		Memo:          "- 开场用雨夜与油花细节立住执灯人职业感\n- 周玄以夜禁试探，沈砚藏住残玉与旧灯芯\n- 结尾留下赴幽冥鬼市查灯芯来历的钩子",
		DraftContent:  ch1Draft,
		Status:        "drafted",
		BoundEntities: model.BoundEntities{
			CharacterIDs: []string{shenYan.ID, zhouXuan.ID},
			ItemIDs:      []string{hanSuiDan.ID, canYu.ID},
			HookIDs:      []string{h1.ID, h2.ID, h3.ID},
			RuleIDs:      []string{r1.ID, r2.ID},
		},
	})
	if err != nil {
		return proj, err
	}
	_, _ = s.CommitChapter(ctx, ch1.ID, model.StateDiff{
		ChapterSummary: "沈砚查实执灯阁灵油被掺凡俗松脂，避开周玄试探，决定携寒髓丹与青冥残玉夜赴幽冥鬼市。",
	})

	ch2Draft := `鬼市南巷的青铜风铃只响半声就停了。

陆九坐在高柜台后，半张脸埋在乌木算盘的阴影里。他用骨铲敲了敲油纸包着的木匣边沿：“三阶寒髓丹，成色倒像十年前宗门内府流出来的旧货。沈小友戴着铁面具进来，总不能只为了让我掌掌眼吧？”

沈砚将一只手平按在桌面上，指骨沉稳：“我想看十年前那张血契的火漆。”

陆九眯着眼笑了半声，干瘦手指忽然越过丹药边缘，往沈砚腕骨处轻轻一搭——听骨术的凉意顺着尺泽穴往里探了一寸：“北街口那盏红灯笼，是周玄的人。拿半枚丹，换一张拓印，剩下的半枚，你得告诉我是谁教你查剑冢废渠的。”`

	ch2, err := s.CreateChapter(ctx, model.Chapter{
		ProjectID:     proj.ID,
		VolumeID:      vol.ID,
		ChapterNumber: 2,
		Title:         "鬼市听骨",
		Outline:       "沈砚戴面具赴幽冥鬼市当铺，以寒髓丹换取陆九手中十年前血契火漆拓印，遭听骨术试探与戒律堂外围盯梢。",
		Memo:          "- 陆九用听骨术试探沈砚伤势与跟脚\n- 寒髓丹作为筹码，控制不可白给\n- 揭示周玄暗哨已在北街口蹲守，逼出退路抉择",
		DraftContent:  ch2Draft,
		Status:        "drafted",
		BoundEntities: model.BoundEntities{
			CharacterIDs: []string{shenYan.ID, luJiu.ID, suQingLi.ID, zhouXuan.ID},
			ItemIDs:      []string{hanSuiDan.ID, canYu.ID, xueQiJuan.ID},
			HookIDs:      []string{h3.ID, h4.ID},
			RuleIDs:      []string{r1.ID},
		},
	})
	if err != nil {
		return proj, err
	}

	_, _ = s.CreateChapter(ctx, model.Chapter{
		ProjectID:     proj.ID,
		VolumeID:      vol.ID,
		ChapterNumber: 3,
		Title:         "血契旧账",
		Outline:       "沈砚凭借灯芯暗线反咬陆九拿到拓印，与巷外接应的苏清璃联手甩开戒律堂暗哨，查出玄鸟印源自十年主峰密库。",
		Status:        "planned",
		BoundEntities: model.BoundEntities{
			CharacterIDs: []string{shenYan.ID, suQingLi.ID, luJiu.ID, xuanMing.ID},
			ItemIDs:      []string{canYu.ID, xueQiJuan.ID},
			HookIDs:      []string{h2.ID, h4.ID},
			RuleIDs:      []string{r1.ID},
		},
	})

	// 9. Seed 1 Immersive Walk Session so Walk theater is immediately showcase-ready
	_, _ = s.CreateWalkSession(ctx, model.WalkSession{
		ProjectID: proj.ID,
		ChapterID: ch2.ID,
		Mode:      "roleplay",
		RuleMode:  "strict_ooc",
		Persona:   shenYan.Name,
		Title:     "代入「沈砚」试演 · 鬼市听骨",
		Messages: []model.WalkMessage{
			{
				Role:      "user",
				Content:   "我按住木匣不让陆九掀盖，声音放低：“火漆拓印看一眼，寒髓丹留半枚定金。”",
				CreatedAt: NowISO(),
			},
			{
				Role:    "assistant",
				Content: "陆九把骨铲丢进木匣，干瘦的手指缓缓伸向油纸丹药，指尖却故意绕过丹药边缘，往你按在桌面上的腕骨轻轻一搭——听骨术的凉意顺着尺泽穴往里探了一寸。\n\n“想看火漆也行。”他眯着眼试探你脉门反应，“但只看拓印，不许带走原卷。而且出了这道门，戒律堂周玄的人此刻就在北街口喝茶，你确定自己兜得住？”\n\n--- ACTIONS ---\n1. 我借口诊脉反扣他腕骨，压低声问灯油旧账\n2. 取出半枚寒髓丹敲定拓印，假意从南巷暗渠脱身\n3. 按住衣襟内发烫的残玉，先试探巷外苏清璃是否在接应",
				CreatedAt: NowISO(),
			},
		},
		State: model.WalkSessionState{MaxOOC: 5},
	})

	// 10. Seed 1 Storyline so Storyline Progress Engine is ready out of the box
	_, _ = s.CreateStoryline(ctx, model.Storyline{
		ProjectID:    proj.ID,
		Title:        "执灯阁验油与鬼市血契",
		Kind:         "main",
		CharacterIDs: []string{shenYan.ID, zhouXuan.ID, luJiu.ID},
		CurrentState: "第1章已查实执灯阁灯油掺松脂并避开周玄试探，准备携寒髓丹赴鬼市换火漆拓印",
		Beats: []model.StoryBeat{
			{Title: "验出灯油掺假", Done: true, ChapterNumber: 1},
			{Title: "鬼市听骨换火漆拓印", Done: false},
			{Title: "查清主峰十年血契买主", Done: false},
		},
	})

	return proj, nil
}
