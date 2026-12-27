// This DLL is loaded by the CEF sandbox bootstrap, including in its children.
#include "include/cef_app.h"
#include "include/cef_client.h"
#include "include/cef_sandbox_win.h"

#include <charconv>
#include <map>
#include <memory>
#include <string>
#include <shlobj.h>
#include <shldisp.h>
#include <wrl/client.h>

#include "actions.h"

namespace {

// Ask the existing Explorer desktop to open the approved address. A browser
// launched directly by CEF would inherit the supervisor's kill-on-close job.
bool OpenInDesktopShell(const wchar_t* target) {
  using Microsoft::WRL::ComPtr;
  ComPtr<IShellWindows> windows;
  if (FAILED(CoCreateInstance(CLSID_ShellWindows, nullptr, CLSCTX_LOCAL_SERVER,
                              IID_PPV_ARGS(&windows)))) return false;
  VARIANT empty{}, desktop{};
  desktop.vt = VT_I4;
  desktop.lVal = CSIDL_DESKTOP;
  long hwnd = 0;
  ComPtr<IDispatch> dispatch;
  ComPtr<IServiceProvider> services;
  ComPtr<IShellBrowser> shell;
  ComPtr<IShellView> view;
  ComPtr<IDispatch> background;
  ComPtr<IShellFolderViewDual> folder;
  ComPtr<IDispatch> application;
  ComPtr<IShellDispatch2> explorer;
  if (windows->FindWindowSW(&desktop, &empty, SWC_DESKTOP, &hwnd, SWFO_NEEDDISPATCH,
                            &dispatch) != S_OK || !dispatch ||
      FAILED(dispatch.As(&services)) ||
      FAILED(services->QueryService(SID_STopLevelBrowser, IID_PPV_ARGS(&shell))) ||
      FAILED(shell->QueryActiveShellView(&view)) ||
      // The desktop view exposes its background through IDispatch. Asking
      // GetItemObject for IShellFolderViewDual directly can return E_NOINTERFACE.
      FAILED(view->GetItemObject(SVGIO_BACKGROUND, IID_PPV_ARGS(&background))) ||
      !background || FAILED(background.As(&folder)) ||
      FAILED(folder->get_Application(&application)) || !application ||
      FAILED(application.As(&explorer))) return false;
  BSTR url = SysAllocString(target);
  if (!url) return false;
  const HRESULT hr = explorer->ShellExecute(url, empty, empty, empty, empty);
  SysFreeString(url);
  return hr == S_OK;
}

void ConfirmLink(HWND owner, const wchar_t* target) {
  const std::wstring message = std::wstring(
      L"在默认浏览器打开此公开链接？\nOpen this link in your default browser?\n\n") +
      target + L"\n\nCtrl+C 可复制提示 / Copy this message with Ctrl+C";
  if (MessageBoxW(owner, message.c_str(), L"AskSolver", MB_YESNO | MB_DEFBUTTON2 |
                  MB_ICONQUESTION) != IDYES) return;
  if (!OpenInDesktopShell(target)) {
    std::wstring error = L"未能打开浏览器，按 Ctrl+C 复制地址。\n"
                         L"Browser unavailable. Press Ctrl+C to copy the address.\n\n";
    MessageBoxW(owner, (error + target).c_str(), L"AskSolver", MB_OK | MB_ICONINFORMATION);
  }
}

// CEF can deliver the download control before or after the path request.
// Keep cancellation tied to the item ID, including a dismissed file dialog.
struct Transfer {
  void Cancel() {
    canceled = true;
    if (control && !sent) {
      sent = true;
      control->Cancel();
    }
  }
  bool canceled = false;
  bool sent = false;
  CefRefPtr<CefDownloadItemCallback> control;
};

// A renderer can suggest a display name, never a destination. Only a path
// returned by the native Save As dialog can reach Continue.
class ExportChoice final : public CefRunFileDialogCallback {
 public:
  ExportChoice(std::shared_ptr<Transfer> transfer, CefRefPtr<CefBeforeDownloadCallback> callback,
               bool json, const std::wstring& profile)
      : transfer_(transfer), callback_(callback), extension_(json ? L".json" : L".md"),
        managed_(profile.substr(0, profile.rfind(L'\\') + 1)) {}

  void OnFileDialogDismissed(const std::vector<CefString>& paths) override {
    if (paths.size() != 1 || transfer_->canceled) {
      transfer_->Cancel();
      return;
    }
    const auto path = paths[0].ToWString();
    const auto dot = path.rfind(L'.');
    // The parent of the transient profile is the application tree. A backup
    // there could vanish at exit or invalidate a version's file inventory.
    if (managed_.empty() || _wcsnicmp(path.c_str(), managed_.c_str(), managed_.size()) == 0 ||
        path.size() < 4 || path[1] != L':' || path[2] != L'\\' ||
        path.find(L':', 2) != std::wstring::npos || dot == std::wstring::npos ||
        _wcsicmp(path.c_str() + dot, extension_) != 0) {
      transfer_->Cancel();
      MessageBoxW(nullptr, L"未保存。请选择应用目录外的本地文件夹，保留文件扩展名。\n"
                           L"Not saved. Choose a local folder outside AskSolver and keep the extension.",
                  L"AskSolver", MB_OK | MB_ICONWARNING);
      return;
    }
    callback_->Continue(paths[0], false);
  }
 private:
  std::shared_ptr<Transfer> transfer_;
  CefRefPtr<CefBeforeDownloadCallback> callback_;
  const wchar_t* extension_;
  const std::wstring managed_;
  IMPLEMENT_REFCOUNTING(ExportChoice);
};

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
  View(const std::string& origin, const std::wstring& profile)
      : prefix_(origin + "/"), profile_(profile) {}
  CefRefPtr<CefLifeSpanHandler> GetLifeSpanHandler() override { return this; }
  CefRefPtr<CefRequestHandler> GetRequestHandler() override { return this; }
  CefRefPtr<CefDownloadHandler> GetDownloadHandler() override { return this; }
  CefRefPtr<CefPermissionHandler> GetPermissionHandler() override { return this; }
  CefRefPtr<CefContextMenuHandler> GetContextMenuHandler() override { return this; }

  // The parent owns the native chrome. The renderer has no privileged JS API.
  void OnAfterCreated(CefRefPtr<CefBrowser> browser) override { browser_ = browser; }
  void OnBeforeClose(CefRefPtr<CefBrowser>) override {
    transfers_.clear();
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
  bool OnBeforePopup(CefRefPtr<CefBrowser>, CefRefPtr<CefFrame> frame, int,
                     const CefString& target, const CefString&, cef_window_open_disposition_t,
                     bool gesture, const CefPopupFeatures&, CefWindowInfo&, CefRefPtr<CefClient>&,
                     CefBrowserSettings&, CefRefPtr<CefDictionaryValue>&, bool*) override {
    OfferLink(frame, target, gesture);
    return true;
  }
  bool OnOpenURLFromTab(CefRefPtr<CefBrowser>, CefRefPtr<CefFrame> frame,
                        const CefString& target, cef_window_open_disposition_t, bool gesture) override {
    OfferLink(frame, target, gesture);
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
  bool CanDownload(CefRefPtr<CefBrowser>, const CefString& url,
                   const CefString& method) override {
    return method == "GET" && url.ToString().starts_with("blob:" + prefix_);
  }

  bool OnBeforeDownload(CefRefPtr<CefBrowser> browser, CefRefPtr<CefDownloadItem> item,
                        const CefString& suggested,
                        CefRefPtr<CefBeforeDownloadCallback> callback) override {
    if (!item->IsValid()) return true;
    auto transfer = TransferFor(item->GetId());
    auto frame = browser->GetMainFrame();
    if (!frame || !frame->GetURL().ToString().starts_with(prefix_) ||
        item->GetOriginalUrl() != item->GetURL() ||
        !item->GetURL().ToString().starts_with("blob:" + prefix_) ||
        !workbench::ExportType(suggested.ToString(), item->GetMimeType().ToString())) {
      transfer->Cancel();
      return true;  // Never delegate a rejected item to a default path.
    }
    const bool json = suggested.ToString().ends_with(".json");
    auto host = browser->GetHost();
    host->RunFileDialog(FILE_DIALOG_SAVE, "", suggested, {json ? ".json" : ".md"},
                        new ExportChoice(transfer, callback, json, profile_));
    return true;
  }

  void OnDownloadUpdated(CefRefPtr<CefBrowser> browser, CefRefPtr<CefDownloadItem> item,
                         CefRefPtr<CefDownloadItemCallback> control) override {
    if (!item->IsValid()) return;
    if (item->IsInProgress()) {
      auto transfer = TransferFor(item->GetId());
      transfer->control = control;
      if (transfer->canceled) transfer->Cancel();
      return;
    }
    transfers_.erase(item->GetId());
    if (item->IsInterrupted() &&
        item->GetURL().ToString().starts_with("blob:" + prefix_)) {
      MessageBoxW(GetAncestor(browser->GetHost()->GetWindowHandle(), GA_ROOT),
                  L"导出中断，请检查磁盘空间和目录权限后重试。\n"
                  L"Export interrupted. Check disk space and folder permissions.",
                  L"AskSolver", MB_OK | MB_ICONWARNING);
    }
  }
  bool OnShowPermissionPrompt(CefRefPtr<CefBrowser>, uint64_t, const CefString&,
                              uint32_t, CefRefPtr<CefPermissionPromptCallback> cb) override {
    cb->Continue(CEF_PERMISSION_RESULT_DENY);
    return true;
  }
  void OnBeforeContextMenu(CefRefPtr<CefBrowser>, CefRefPtr<CefFrame>,
                           CefRefPtr<CefContextMenuParams>, CefRefPtr<CefMenuModel> menu) override {
    // Preserve CEF's localized labels, accelerators and disabled states.
    // No navigation, inspect, external search or privileged clipboard API.
    for (size_t i = menu->GetCount(); i > 0; --i) {
      switch (menu->GetCommandIdAt(i - 1)) {
        case MENU_ID_UNDO:
        case MENU_ID_REDO:
        case MENU_ID_CUT:
        case MENU_ID_COPY:
        case MENU_ID_PASTE:
        case MENU_ID_SELECT_ALL:
          break;
        default:
          menu->RemoveAt(i - 1);
      }
    }
  }

  static LRESULT CALLBACK WindowProc(HWND hwnd, UINT message, WPARAM w, LPARAM l) {
    if (message == WM_NCCREATE) {
      auto* data = reinterpret_cast<CREATESTRUCTW*>(l);
      SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(data->lpCreateParams));
    }
    auto* view = reinterpret_cast<View*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
    if (view && view->browser_) {
      if (message == kConfirmLink) {
        if (view->pending_link_) {
          ConfirmLink(hwnd, view->pending_link_);
          view->pending_link_ = nullptr;
        }
        return 0;
      }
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
  std::map<uint32_t, std::shared_ptr<Transfer>> transfers_;
  std::shared_ptr<Transfer> TransferFor(uint32_t id) {
    auto& transfer = transfers_[id];
    if (!transfer) transfer = std::make_shared<Transfer>();
    return transfer;
  }

  static constexpr UINT kConfirmLink = WM_APP + 1;
  const wchar_t* pending_link_ = nullptr;
  void OfferLink(CefRefPtr<CefFrame> frame, const CefString& target, bool gesture) {
    if (!browser_ || !frame || pending_link_) return;
    pending_link_ = workbench::PublicLink(target.ToWString(), frame->IsMain(),
                                          frame->GetURL().ToString().starts_with(prefix_), gesture);
    if (!pending_link_) return;
    // Defer the modal prompt until CEF has rejected the popup.
    HWND root = GetAncestor(browser_->GetHost()->GetWindowHandle(), GA_ROOT);
    if (!root || !PostMessageW(root, kConfirmLink, 0, 0)) pending_link_ = nullptr;
  }

  bool renderer_failed_ = false;
  const std::string prefix_;
  const std::wstring profile_;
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

int RunWindow(HINSTANCE instance, const std::string& origin, const std::string& ticket,
              const std::wstring& profile) {
  CefRefPtr<View> view = new View(origin, profile);
  WNDCLASSEXW wc{};
  wc.cbSize = sizeof(wc);
  wc.hInstance = instance;
  wc.lpfnWndProc = View::WindowProc;
  wc.lpszClassName = L"AskSolver.Native.Workbench";
  wc.hCursor = LoadCursorW(nullptr, IDC_ARROW);
  // The bootstrap is supplied by CEF. Our own DLL holds the branded resources.
  const auto module = GetModuleHandleW(L"AskSolverWindow.dll");
  auto icon = [module](int w, int h) {
    return static_cast<HICON>(LoadImageW(module, MAKEINTRESOURCEW(101), IMAGE_ICON,
                                         GetSystemMetrics(w), GetSystemMetrics(h), LR_SHARED));
  };
  wc.hIcon = icon(SM_CXICON, SM_CYICON);
  wc.hIconSm = icon(SM_CXSMICON, SM_CYSMICON);
  if (!RegisterClassExW(&wc)) return 11;
  auto hwnd = CreateWindowExW(0, wc.lpszClassName, L"AskSolver · 研究工作台",
      WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN, CW_USEDEFAULT, CW_USEDEFAULT,
      1320, 850, nullptr, nullptr, instance, view.get());
  if (!hwnd) return 12;
  RECT r{};
  GetClientRect(hwnd, &r);
  CefWindowInfo info;
  info.SetAsChild(hwnd, CefRect(0, 0, r.right, r.bottom));
  info.runtime_style = CEF_RUNTIME_STYLE_ALLOY;
  if (!CefBrowserHost::CreateBrowserSync(info, view, origin + "/solver/real#" + ticket,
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
  const int status = RunWindow(instance, origin, ticket, profile);
  CefShutdown();
  return status;
}
