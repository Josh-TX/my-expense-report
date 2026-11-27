//go:build !embed_frontend

package webui

import "embed"

var distFS embed.FS

const embedded = false
