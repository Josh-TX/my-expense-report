// Package webui serves the embedded Vue frontend.
package webui

import (
	"io/fs"
	"log"
	"net/http"
	"path"
	"strings"
)

// Handler serves static files from the embedded dist, falling back to index.html (SPA).
// Without the embed_frontend build tag it logs a notice and serves 404s.
func Handler() http.Handler {
	if !embedded {
		log.Println("no frontend embedded, use the Vite dev server")
		return http.NotFoundHandler()
	}
	sub, err := fs.Sub(distFS, "dist")
	if err != nil {
		log.Fatalf("webui: %v", err)
	}
	files := http.FileServerFS(sub)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		if p == "" {
			p = "index.html"
		}
		if _, err := fs.Stat(sub, p); err != nil {
			r.URL.Path = "/" // SPA fallback
		}
		files.ServeHTTP(w, r)
	})
}
