//go:build !windows

package jobs

import "os"

// Do not silently run without a process lock on unvalidated platforms.
func acquire(string) (*os.File, error) { return nil, ErrJournal }
