package db

import (
	"database/sql"
	_ "embed"
	"fmt"
	"os"
	"path/filepath"

	_ "modernc.org/sqlite"
)

//go:embed schema.sql
var schemaSQL string

// Open opens a SQLite database at path (or ":memory:"), applies PRAGMA settings,
// and executes the embedded schema migration.
func Open(path string) (*sql.DB, error) {
	if path != ":memory:" && path != "" {
		dir := filepath.Dir(path)
		if dir != "" && dir != "." {
			if err := os.MkdirAll(dir, 0o755); err != nil {
				return nil, fmt.Errorf("create db dir: %w", err)
			}
		}
	}

	dsn := path
	if path != ":memory:" {
		dsn = fmt.Sprintf("file:%s?_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)&_pragma=foreign_keys(1)", filepath.ToSlash(path))
	}

	conn, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	if path == ":memory:" {
		// Keep a single connection for in-memory DBs so state isn't isolated per pool conn.
		conn.SetMaxOpenConns(1)
	} else {
		conn.SetMaxOpenConns(4)
	}

	if _, err := conn.Exec(schemaSQL); err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("apply schema: %w", err)
	}
	if err := ensureWalkSessionColumns(conn); err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("migrate walk_sessions: %w", err)
	}

	return conn, nil
}

func ensureWalkSessionColumns(conn *sql.DB) error {
	rows, err := conn.Query(`PRAGMA table_info(walk_sessions)`)
	if err != nil {
		return err
	}
	cols := map[string]bool{}
	for rows.Next() {
		var cid int
		var name, colType string
		var notNull, pk int
		var dflt sql.NullString
		if err := rows.Scan(&cid, &name, &colType, &notNull, &dflt, &pk); err == nil {
			cols[name] = true
		}
	}
	_ = rows.Close()

	if !cols["rule_mode"] {
		if _, err := conn.Exec(`ALTER TABLE walk_sessions ADD COLUMN rule_mode TEXT NOT NULL DEFAULT 'strict_ooc'`); err != nil {
			return err
		}
	}
	if !cols["state_json"] {
		if _, err := conn.Exec(`ALTER TABLE walk_sessions ADD COLUMN state_json TEXT NOT NULL DEFAULT ''`); err != nil {
			return err
		}
	}
	return nil
}
