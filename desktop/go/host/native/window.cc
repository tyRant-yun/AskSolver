// This DLL is loaded by the CEF sandbox bootstrap, including in its children.
#include "include/cef_app.h"
#include "include/cef_client.h"
#include "include/cef_sandbox_win.h"

#include <charconv>
#include <string>

namespace {

class OfflineApp final : public CefApp {
 public:
  void OnBeforeCommandLineProcessing(const CefString& process,
                                     CefRefPtr<CefCommandLine> cmd) override {
    if (!process.empty()) return;
    for (const char* flag : {"disable-gpu", "disable-background-networking",
                             "disable-component-update", "disable-extensions",
                             "disable-sync", "no-proxy-server"}) {
      cmd->AppendSwitch(flag);
    }
    cmd->AppendSwitchWithValue("host-resolver-rules",
                               "MAP * ~NOTFOUND, EXCLUDE 127.0.0.1");
  }
  IMPLEMENT_REFCOUNTING(OfflineApp);
};

class View final : public CefClient, public CefLifeSpanHandler,
                   public CefRequestHandler, public CefResourceRequestHandler,
                   public CefDownloadHandler, public CefPermissionHandler,
                   public CefContextMenuHandler {
 public:
  explicit View(const std::string& origin) : prefix_(origin + "/") {}
  CefRefPtr<CefLifeSpanHandler> GetLifeSpanHandler() override { return this; }
  CefRefPtr<CefRequestHandler> GetRequestHandler() override { return this; }
  CefRefPtr<CefDownloadHandler> GetDownloadHandler() override { return this; }
  CefRefPtr<CefPermissionHandler> GetPermissionHandler() override { return this; }
  CefRefPtr<CefContextMenuHandler> GetContextMenuHandler() override { return this; }

  // The parent owns the native chrome. The renderer has no privileged JS API.
  void OnAfterCreated(CefRefPtr<CefBrowser> browser) override { browser_ = browser; }
  void OnBeforeClose(CefRefPtr<CefBrowser>) override {
    browser_ = nullptr;
    CefQuitMessageLoop();
  }
  void OnRenderProcessTerminated(CefRefPtr<CefBrowser> browser, TerminationStatus,
                                 int, const CefString&) override {
    // Never leave an empty window after a renderer crash. Let the supervisor
    // drain the business service before displaying recovery instructions.
    if (!browser_) return;
    renderer_failed_ = true;
    browser->GetHost()->CloseBrowser(true);
  }
  bool renderer_failed() const { return renderer_failed_; }
  bool OnBeforePopup(CefRefPtr<CefBrowser>, CefRefPtr<CefFrame>, int,
                     const CefString&, const CefString&, cef_window_open_disposition_t,
                     bool, const CefPopupFeatures&, CefWindowInfo&, CefRefPtr<CefClient>&,
                     CefBrowserSettings&, CefRefPtr<CefDictionaryValue>&, bool*) override {
    return true;
  }
  bool OnOpenURLFromTab(CefRefPtr<CefBrowser>, CefRefPtr<CefFrame>,
                        const CefString&, cef_window_open_disposition_t, bool) override {
    return true;
  }
  bool OnBeforeBrowse(CefRefPtr<CefBrowser>, CefRefPtr<CefFrame> frame,
                      CefRefPtr<CefRequest> request, bool, bool) override {
    return !frame->IsMain() || !request->GetURL().ToString().starts_with(prefix_);
  }
  CefRefPtr<CefResourceRequestHandler> GetResourceRequestHandler(
      CefRefPtr<CefBrowser>, CefRefPtr<CefFrame>, CefRefPtr<CefRequest>,
      bool, bool, const CefString&, bool&) override { return this; }
  cef_return_value_t OnBeforeResourceLoad(CefRefPtr<CefBrowser>, CefRefPtr<CefFrame>,
                                          CefRefPtr<CefRequest> request,
                                          CefRefPtr<CefCallback>) override {
    const auto url = request->GetURL().ToString();
    return url.starts_with(prefix_) || url.starts_with("data:") ||
           url.starts_with("blob:" + prefix_) ? RV_CONTINUE : RV_CANCEL;
  }
  bool CanDownload(CefRefPtr<CefBrowser>, const CefString&, const CefString&) override {
    return false;
  }
  bool OnShowPermissionPrompt(CefRefPtr<CefBrowser>, uint64_t, const CefString&,
                              uint32_t, CefRefPtr<CefPermissionPromptCallback> cb) override {
    cb->Continue(CEF_PERMISSION_RESULT_DENY);
    return true;
  }
  void OnBeforeContextMenu(CefRefPtr<CefBrowser>, CefRefPtr<CefFrame>,
                           CefRefPtr<CefContextMenuParams>, CefRefPtr<CefMenuModel> menu) override {
    menu->Clear();
  }

  static LRESULT CALLBACK WindowProc(HWND hwnd, UINT message, WPARAM w, LPARAM l) {
    if (message == WM_NCCREATE) {
      auto* data = reinterpret_cast<CREATESTRUCTW*>(l);
      SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(data->lpCreateParams));
    }
    auto* view = reinterpret_cast<View*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
    if (view && view->browser_) {
      auto host = view->browser_->GetHost();
      if (message == WM_CLOSE && !host->TryCloseBrowser()) return 0;
      if (message == WM_SETFOCUS) host->SetFocus(true);
      if (message == WM_SIZE && w != SIZE_MINIMIZED) {
        MoveWindow(host->GetWindowHandle(), 0, 0, LOWORD(l), HIWORD(l), TRUE);
        return 0;
      }
    }
    return DefWindowProcW(hwnd, message, w, l);
  }

 private:
  bool renderer_failed_ = false;
  const std::string prefix_;
  CefRefPtr<CefBrowser> browser_;  // UI thread only.
  IMPLEMENT_REFCOUNTING(View);
};

bool ReadLaunch(std::string& origin, std::string& ticket, std::wstring& profile) {
  HANDLE pipe = GetStdHandle(STD_INPUT_HANDLE);
  if (GetFileType(pipe) != FILE_TYPE_PIPE) return false;
  std::string line;
  for (;;) {
    char byte;
    DWORD count;
    if (line.size() > 160 || !ReadFile(pipe, &byte, 1, &count, nullptr) || count != 1)
      return false;
    if (byte == '\n') break;
    line += byte;
  }
  const auto sep = line.find(' ');
  if (!line.starts_with("127.0.0.1:") || sep < 11 || sep > 15 ||
      line.size() < sep + 76 || line[sep + 65] != ' ') return false;
  int port = 0;
  const auto parsed = std::from_chars(line.data() + 10, line.data() + sep, port);
  if (parsed.ec != std::errc{} || parsed.ptr != line.data() + sep ||
      port < 1024 || port > 65535) return false;
  ticket = line.substr(sep + 1, 64);
  const auto name = line.substr(sep + 66);
  if (ticket.find_first_not_of("0123456789abcdef") != std::string::npos ||
      !name.starts_with(".browser-") ||
      name.find_first_not_of("0123456789", 9) != std::string::npos) return false;
  // The supervisor creates a fresh directory outside the versioned payload.
  // Its private environment names that directory, never the real user profile.
  const DWORD size = GetEnvironmentVariableW(L"LOCALAPPDATA", nullptr, 0);
  if (!size || size > 32767) return false;
  profile.resize(size);
  if (GetEnvironmentVariableW(L"LOCALAPPDATA", profile.data(), size) != size - 1)
    return false;
  profile.pop_back();
  if (profile.size() < 4 || profile[1] != L':' || profile[2] != L'\\' ||
      !profile.ends_with(L"\\" + std::wstring(name.begin(), name.end()))) return false;
  const DWORD attributes = GetFileAttributesW(profile.c_str());
  if (attributes == INVALID_FILE_ATTRIBUTES || !(attributes & FILE_ATTRIBUTE_DIRECTORY) ||
      (attributes & FILE_ATTRIBUTE_REPARSE_POINT)) return false;
  origin = "http://" + line.substr(0, sep);
  return true;
}

int RunWindow(HINSTANCE instance, const std::string& origin, const std::string& ticket) {
  CefRefPtr<View> view = new View(origin);
  WNDCLASSW wc{};
  wc.hInstance = instance;
  wc.lpfnWndProc = View::WindowProc;
  wc.lpszClassName = L"AskSolver.Native.Workbench";
  wc.hCursor = LoadCursorW(nullptr, IDC_ARROW);
  if (!RegisterClassW(&wc)) return 11;
  auto hwnd = CreateWindowExW(0, wc.lpszClassName, L"AskSolver · 研究工作台",
      WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN, CW_USEDEFAULT, CW_USEDEFAULT,
      1320, 850, nullptr, nullptr, instance, view.get());
  if (!hwnd) return 12;
  RECT r{};
  GetClientRect(hwnd, &r);
  CefWindowInfo info;
  info.SetAsChild(hwnd, CefRect(0, 0, r.right, r.bottom));
  info.runtime_style = CEF_RUNTIME_STYLE_ALLOY;
  if (!CefBrowserHost::CreateBrowserSync(info, view, origin + "/play#" + ticket,
                                          CefBrowserSettings(), nullptr, nullptr)) {
    DestroyWindow(hwnd);
    return 13;
  }
  ShowWindow(hwnd, SW_SHOWNORMAL);
  UpdateWindow(hwnd);
  CefRunMessageLoop();
  if (IsWindow(hwnd)) DestroyWindow(hwnd);
  return view->renderer_failed() ? 16 : 0;
}
}  // namespace

CEF_BOOTSTRAP_EXPORT int RunWinMain(HINSTANCE instance, LPWSTR, int,
                                    void* sandbox, cef_version_info_t*) {
  if (!sandbox) return 10;
  CefMainArgs args(instance);
  const int result = CefExecuteProcess(args, nullptr, sandbox);
  if (result >= 0) return result;
  std::string origin, ticket;
  std::wstring profile;
  if (!ReadLaunch(origin, ticket, profile)) return 14;
  CefSettings settings;
  CefString(&settings.root_cache_path) = profile;
  CefString(&settings.cache_path) = profile;
  CefString(&settings.locale) = "zh-CN";
  settings.log_severity = LOGSEVERITY_DISABLE;
  if (!CefInitialize(args, settings, new OfflineApp, sandbox)) return 15;
  const int status = RunWindow(instance, origin, ticket);
  CefShutdown();
  return status;
}
