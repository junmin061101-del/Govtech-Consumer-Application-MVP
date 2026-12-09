// 구조 수집 결과 보기 (확장 프로그램 내부 화면)
(async () => {
  const { careosStructure } = await chrome.storage.session.get("careosStructure");
  const text = careosStructure ? JSON.stringify(careosStructure, null, 2) : "모은 구조가 없어요. 아이사랑 화면에서 Alt+Shift+S 를 눌러 주세요.";
  document.getElementById("out").textContent = text;
  document.getElementById("copy").addEventListener("click", async () => {
    await navigator.clipboard.writeText(text);
    document.getElementById("copy").textContent = "복사했어요";
  });
})();
