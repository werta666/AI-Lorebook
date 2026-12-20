PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS projects (
    id           TEXT PRIMARY KEY,
    title        TEXT NOT NULL,
    genre        TEXT NOT NULL DEFAULT '',
    tone         TEXT NOT NULL DEFAULT '',
    pov          TEXT NOT NULL DEFAULT '',
    target_words INTEGER NOT NULL DEFAULT 3000,
    prohibitions TEXT NOT NULL DEFAULT '',
    style_guide  TEXT NOT NULL DEFAULT '',
    brief        TEXT NOT NULL DEFAULT '',
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS world_rules (
    id         TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    category   TEXT NOT NULL DEFAULT '',
    title      TEXT NOT NULL,
    content    TEXT NOT NULL DEFAULT '',
    priority   INTEGER NOT NULL DEFAULT 2,
    tags       TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_world_rules_project ON world_rules(project_id, priority);

CREATE TABLE IF NOT EXISTS characters (
    id          TEXT PRIMARY KEY,
    project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    aliases     TEXT NOT NULL DEFAULT '[]',
    role        TEXT NOT NULL DEFAULT 'supporting',
    faction     TEXT NOT NULL DEFAULT '',
    personality TEXT NOT NULL DEFAULT '',
    motivation  TEXT NOT NULL DEFAULT '',
    voice_style TEXT NOT NULL DEFAULT '',
    status      TEXT NOT NULL DEFAULT 'alive',
    location    TEXT NOT NULL DEFAULT '',
    power_level TEXT NOT NULL DEFAULT '',
    knowledge   TEXT NOT NULL DEFAULT '',
    notes       TEXT NOT NULL DEFAULT '',
    updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_characters_project ON characters(project_id);

CREATE TABLE IF NOT EXISTS items (
    id                 TEXT PRIMARY KEY,
    project_id         TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name               TEXT NOT NULL,
    category           TEXT NOT NULL DEFAULT '',
    grade              TEXT NOT NULL DEFAULT '',
    description        TEXT NOT NULL DEFAULT '',
    owner_character_id TEXT NOT NULL DEFAULT '',
    location           TEXT NOT NULL DEFAULT '',
    quantity           INTEGER NOT NULL DEFAULT 1,
    status             TEXT NOT NULL DEFAULT 'intact',
    updated_at         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_items_project ON items(project_id);

CREATE TABLE IF NOT EXISTS skills (
    id                 TEXT PRIMARY KEY,
    project_id         TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name               TEXT NOT NULL,
    category           TEXT NOT NULL DEFAULT '',
    owner_character_id TEXT NOT NULL DEFAULT '',
    description        TEXT NOT NULL DEFAULT '',
    prerequisites      TEXT NOT NULL DEFAULT '',
    cost_cooldown      TEXT NOT NULL DEFAULT '',
    proficiency        TEXT NOT NULL DEFAULT '',
    updated_at         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_skills_project ON skills(project_id);

CREATE TABLE IF NOT EXISTS timeline_events (
    id               TEXT PRIMARY KEY,
    project_id       TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    story_time       TEXT NOT NULL DEFAULT '',
    sort_order       INTEGER NOT NULL DEFAULT 0,
    title            TEXT NOT NULL,
    description      TEXT NOT NULL DEFAULT '',
    location         TEXT NOT NULL DEFAULT '',
    chapter_id       TEXT NOT NULL DEFAULT '',
    character_ids    TEXT NOT NULL DEFAULT '[]',
    causal_parent_id TEXT NOT NULL DEFAULT '',
    updated_at       TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_timeline_project ON timeline_events(project_id, sort_order);

CREATE TABLE IF NOT EXISTS plot_hooks (
    id                      TEXT PRIMARY KEY,
    project_id              TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title                   TEXT NOT NULL,
    premise                 TEXT NOT NULL DEFAULT '',
    payoff_timing           TEXT NOT NULL DEFAULT 'mid-arc',
    status                  TEXT NOT NULL DEFAULT 'seed',
    planted_chapter         INTEGER NOT NULL DEFAULT 0,
    last_advanced_chapter   INTEGER NOT NULL DEFAULT 0,
    expected_payoff_chapter INTEGER NOT NULL DEFAULT 0,
    resolved_chapter        INTEGER NOT NULL DEFAULT 0,
    related_entities        TEXT NOT NULL DEFAULT '[]',
    notes                   TEXT NOT NULL DEFAULT '',
    updated_at              TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_hooks_project ON plot_hooks(project_id, status);

CREATE TABLE IF NOT EXISTS volumes (
    id                  TEXT PRIMARY KEY,
    project_id          TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    sort_order          INTEGER NOT NULL DEFAULT 1,
    title               TEXT NOT NULL,
    summary             TEXT NOT NULL DEFAULT '',
    end_state           TEXT NOT NULL DEFAULT '',
    irreversible_change TEXT NOT NULL DEFAULT '',
    created_at          TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_volumes_project ON volumes(project_id, sort_order);

CREATE TABLE IF NOT EXISTS chapters (
    id             TEXT PRIMARY KEY,
    project_id     TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    volume_id      TEXT NOT NULL DEFAULT '',
    chapter_number INTEGER NOT NULL,
    title          TEXT NOT NULL,
    outline        TEXT NOT NULL DEFAULT '',
    memo           TEXT NOT NULL DEFAULT '',
    draft_content  TEXT NOT NULL DEFAULT '',
    canon_content  TEXT NOT NULL DEFAULT '',
    summary        TEXT NOT NULL DEFAULT '',
    word_count     INTEGER NOT NULL DEFAULT 0,
    status         TEXT NOT NULL DEFAULT 'planned',
    bound_entities TEXT NOT NULL DEFAULT '{"character_ids":[],"item_ids":[],"skill_ids":[],"hook_ids":[],"rule_ids":[]}',
    audit_report   TEXT NOT NULL DEFAULT '',
    pending_diff   TEXT NOT NULL DEFAULT '',
    updated_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chapters_project ON chapters(project_id, chapter_number);

CREATE TABLE IF NOT EXISTS chapter_revisions (
    id         TEXT PRIMARY KEY,
    chapter_id TEXT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
    kind       TEXT NOT NULL,
    content    TEXT NOT NULL,
    word_count INTEGER NOT NULL DEFAULT 0,
    note       TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_revisions_chapter ON chapter_revisions(chapter_id, created_at);

CREATE TABLE IF NOT EXISTS state_snapshots (
    id             TEXT PRIMARY KEY,
    project_id     TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    chapter_id     TEXT NOT NULL,
    chapter_number INTEGER NOT NULL,
    snapshot_json  TEXT NOT NULL,
    created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_snapshots_project ON state_snapshots(project_id, chapter_number);

CREATE TABLE IF NOT EXISTS llm_providers (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    api_format TEXT NOT NULL,
    base_url   TEXT NOT NULL,
    api_key    TEXT NOT NULL,
    models     TEXT NOT NULL DEFAULT '[]',
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS role_routes (
    role                 TEXT PRIMARY KEY,
    provider_id          TEXT NOT NULL DEFAULT '',
    model                TEXT NOT NULL DEFAULT '',
    temperature          REAL NOT NULL DEFAULT 0.7,
    max_tokens           INTEGER NOT NULL DEFAULT 4096,
    input_price_per_1m   REAL NOT NULL DEFAULT 0,
    output_price_per_1m  REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS prompt_templates (
    role          TEXT PRIMARY KEY,
    custom_prompt TEXT NOT NULL,
    updated_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS token_usage (
    id                TEXT PRIMARY KEY,
    project_id        TEXT NOT NULL DEFAULT '',
    chapter_id        TEXT NOT NULL DEFAULT '',
    role              TEXT NOT NULL,
    provider_id       TEXT NOT NULL DEFAULT '',
    model             TEXT NOT NULL DEFAULT '',
    prompt_tokens     INTEGER NOT NULL DEFAULT 0,
    completion_tokens INTEGER NOT NULL DEFAULT 0,
    estimated_cost    REAL NOT NULL DEFAULT 0,
    created_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_usage_project ON token_usage(project_id, created_at);

CREATE VIRTUAL TABLE IF NOT EXISTS chapters_fts USING fts5(
    chapter_id UNINDEXED,
    project_id UNINDEXED,
    title,
    content,
    tokenize='trigram'
);

CREATE TABLE IF NOT EXISTS entity_relations (
    id          TEXT PRIMARY KEY,
    project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    source_type TEXT NOT NULL,
    source_id   TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id   TEXT NOT NULL,
    label       TEXT NOT NULL,
    strength    INTEGER NOT NULL DEFAULT 3,
    notes       TEXT NOT NULL DEFAULT '',
    updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_relations_project ON entity_relations(project_id);

CREATE TABLE IF NOT EXISTS walk_sessions (
    id                 TEXT PRIMARY KEY,
    project_id         TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    chapter_id         TEXT NOT NULL DEFAULT '',
    mode               TEXT NOT NULL DEFAULT 'roleplay',
    rule_mode          TEXT NOT NULL DEFAULT 'strict_ooc',
    persona            TEXT NOT NULL DEFAULT '',
    anchor_timeline_id TEXT NOT NULL DEFAULT '',
    title              TEXT NOT NULL DEFAULT '',
    messages_json      TEXT NOT NULL DEFAULT '[]',
    harvest_json       TEXT NOT NULL DEFAULT '',
    state_json         TEXT NOT NULL DEFAULT '',
    created_at         TEXT NOT NULL,
    updated_at         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_walk_project ON walk_sessions(project_id, updated_at);

CREATE TABLE IF NOT EXISTS storylines (
    id            TEXT PRIMARY KEY,
    project_id    TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title         TEXT NOT NULL,
    kind          TEXT NOT NULL DEFAULT 'main',
    status        TEXT NOT NULL DEFAULT 'active',
    summary       TEXT NOT NULL DEFAULT '',
    beats         TEXT NOT NULL DEFAULT '[]',
    progress      INTEGER NOT NULL DEFAULT 0,
    current_state TEXT NOT NULL DEFAULT '',
    character_ids TEXT NOT NULL DEFAULT '[]',
    sort_order    INTEGER NOT NULL DEFAULT 10,
    updated_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_storylines_project ON storylines(project_id, sort_order);

CREATE TABLE IF NOT EXISTS autopilot_jobs (
    id                     TEXT PRIMARY KEY,
    project_id             TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    status                 TEXT NOT NULL DEFAULT 'running',
    request_json           TEXT NOT NULL DEFAULT '{}',
    total                  INTEGER NOT NULL DEFAULT 0,
    completed              INTEGER NOT NULL DEFAULT 0,
    current_chapter_id     TEXT NOT NULL DEFAULT '',
    current_chapter_number INTEGER NOT NULL DEFAULT 0,
    current_stage          TEXT NOT NULL DEFAULT '',
    completed_ids_json     TEXT NOT NULL DEFAULT '[]',
    paused_chapter_id      TEXT NOT NULL DEFAULT '',
    pause_reason           TEXT NOT NULL DEFAULT '',
    error_message          TEXT NOT NULL DEFAULT '',
    logs_json              TEXT NOT NULL DEFAULT '[]',
    created_at             TEXT NOT NULL,
    updated_at             TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_autopilot_jobs_project ON autopilot_jobs(project_id, created_at);

