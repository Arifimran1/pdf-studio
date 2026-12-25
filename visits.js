// Shows "Visitors today / All time". Stays hidden if the counter is not available.
if (!navigator.webdriver) try {
  let id;
  try { id = localStorage.getItem('visitor'); } catch { /* storage blocked */ }
  if (!id) {
    id = crypto.randomUUID();
    try { localStorage.setItem('visitor', id); } catch { /* storage blocked */ }
  }
  const r = await fetch('/api/visits', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }),
  });
  if (r.ok) {
    const { today, total } = await r.json();
    document.querySelector('#vToday').textContent = today.toLocaleString();
    document.querySelector('#vTotal').textContent = total.toLocaleString();
    document.querySelector('#visits').hidden = false;
  }
} catch { /* the converter works without the counter */ }
