// A hash-only link can stay on the offline document. Retry the real document.
document.querySelector('[data-offline-retry]')?.addEventListener('click',event=>{event.preventDefault();location.reload();});
