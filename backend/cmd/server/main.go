package main

import (
	"context"
	"flag"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"storyforge/backend/internal/api"
	"storyforge/backend/internal/db"
	"storyforge/backend/internal/llm"
	"storyforge/backend/internal/store"
)

func main() {
	port := flag.String("port", envOr("PORT", "8080"), "HTTP listen port")
	dbPath := flag.String("db", envOr("STORYFORGE_DB", "./data/storyforge.db"), "SQLite database path")
	staticDir := flag.String("static", envOr("STORYFORGE_STATIC", ""), "Optional frontend static directory")
	flag.Parse()

	conn, err := db.Open(*dbPath)
	if err != nil {
		log.Fatalf("open database: %v", err)
	}
	defer conn.Close()

	st := store.New(conn)
	router := llm.NewRouter(st, llm.NewClient())
	srv := api.NewServer(st, router, *staticDir)

	httpServer := &http.Server{
		Addr:              ":" + *port,
		Handler:           srv.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		log.Printf("StoryForge server listening on http://127.0.0.1:%s (db=%s)", *port, *dbPath)
		if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("listen: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	<-stop

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = httpServer.Shutdown(ctx)
}

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
