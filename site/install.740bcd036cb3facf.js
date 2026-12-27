const copy = document.getElementById("copy-install");
const promptText = document.getElementById("install-prompt");
if (copy && promptText && navigator.clipboard?.writeText) {
  const english = document.documentElement.lang === "en";
  const original = copy.textContent;
  let reset;
  copy.hidden = false;
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(promptText.textContent);
      copy.textContent = english ? "Copied" : "已复制";
    } catch {
      copy.textContent = english ? "Select the text to copy it" : "请选中上面的文字手动复制";
    }
    clearTimeout(reset);
    reset = setTimeout(() => { copy.textContent = original; }, 3000);
  });
}
