//go:build windows && amd64

package startup

import (
	"syscall"
	"unsafe"
)

// Original StartupCover palette in COLORREF order. Only the accent moves.
// Verification, extraction and service readiness drive the status text.
const (
	warm = 0xf4f9fc
	ink  = 0x272c30
)

var gdi = syscall.NewLazyDLL("gdi32.dll")

//go:uintptrescapes
func gdiCall(proc string, args ...uintptr) uintptr {
	v, _, _ := gdi.NewProc(proc).Call(args...)
	return v
}

type rect struct{ left, top, right, bottom int32 }
type art struct {
	background, edge, accent uintptr
	icon, title, body, small uintptr
	frame                    int32
}

func loadIcon(instance, pixels uintptr) uintptr {
	// LR_SHARED gives resource ownership to Windows.
	return uiCall("LoadImageW", instance, 101, 1, pixels, pixels, 0x8000)
}

func font(height int32, weight uintptr) uintptr {
	return gdiCall("CreateFontW", uintptr(height), 0, 0, 0, weight, 0, 0, 0, 1, 0, 0, 5, 0, uintptr(unsafe.Pointer(utf("Segoe UI"))))
}

func (a *art) init(instance uintptr) {
	a.background = gdiCall("CreateSolidBrush", warm)
	a.edge = gdiCall("CreateSolidBrush", 0xd5deec)
	a.accent = gdiCall("CreateSolidBrush", 0x3f60dc)
	a.icon = loadIcon(instance, 40)
	a.title = font(-37, 700)
	a.body = font(-16, 400)
	a.small = font(-14, 400)
}
func (a *art) close() {
	for _, v := range []uintptr{a.background, a.edge, a.accent, a.title, a.body, a.small} {
		if v != 0 {
			gdiCall("DeleteObject", v)
		}
	}
}
func (a *art) advance(hwnd uintptr) {
	a.frame = (a.frame + 1) % 100
	dirty := rect{0, 154, 600, 157}
	uiCall("InvalidateRect", hwnd, uintptr(unsafe.Pointer(&dirty)), 0)
}

func (a *art) paint(hwnd uintptr) {
	var ps [10]uintptr // PAINTSTRUCT on Windows amd64
	dc := uiCall("BeginPaint", hwnd, uintptr(unsafe.Pointer(&ps[0])))
	if dc == 0 {
		return
	}
	defer uiCall("EndPaint", hwnd, uintptr(unsafe.Pointer(&ps[0])))
	var client rect
	uiCall("GetClientRect", hwnd, uintptr(unsafe.Pointer(&client)))
	center := client.right / 2
	fill := func(dc uintptr, r rect, brush uintptr) { uiCall("FillRect", dc, uintptr(unsafe.Pointer(&r)), brush) }
	// BeginPaint clips to the invalid region. On timer ticks only draw the track.
	var clip rect
	gdiCall("GetClipBox", dc, uintptr(unsafe.Pointer(&clip)))
	if clip.top < 154 || clip.bottom > 157 {
		fill(dc, client, a.background)
		uiCall("DrawIconEx", dc, uintptr(center-20), 33, a.icon, 40, 40, 0, 0, 3)
		title := rect{0, 85, client.right, 135}
		old := gdiCall("SelectObject", dc, a.title)
		gdiCall("SetBkMode", dc, 1)
		gdiCall("SetTextColor", dc, ink)
		uiCall("DrawTextW", dc, uintptr(unsafe.Pointer(utf("AskSolver"))), 9, uintptr(unsafe.Pointer(&title)), 0x25)
		gdiCall("SelectObject", dc, old)
	}
	x := center - 106
	shift := min(a.frame, 100-a.frame) * 3
	fill(dc, rect{x, 154, x + shift, 157}, a.edge)
	fill(dc, rect{x + shift, 154, x + shift + 62, 157}, a.accent)
	fill(dc, rect{x + shift + 62, 154, x + 212, 157}, a.edge)
}
