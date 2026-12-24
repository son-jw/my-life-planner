// Application-level defense for static hosting. This is not an HTTP
// frame-ancestors/X-Frame-Options replacement: the document itself can load.
export function allowTopLevelApp(win,doc){
  if(win.top===win.self)return true;
  // Never restore a session or load personal data inside an embedded document.
  const message=doc.createElement('p');
  message.textContent='Dayweave는 브라우저에서 직접 열어 주세요.';
  doc.body.replaceChildren(message);
  return false;
}
