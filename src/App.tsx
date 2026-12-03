import { useState } from 'react';
import Game from './ui/Game';

export default function App() {
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);
  if (started) return <Game />;
  return <main className="min-h-dvh grid place-content-center gap-4 bg-slate-950 text-white text-center p-6">
    <h1 className="text-3xl font-bold">پروژهٔ جنسیس</h1>
    <button className="rounded-xl bg-amber-400 text-slate-950 px-5 py-3" onClick={async () => {
      try { await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); setStarted(true); }
      catch { setFailed(true); }
    }}>شروع تمام‌صفحه</button>
    {failed && <p role="status">مرورگر اجازهٔ تمام‌صفحه نداد. در کروم دسکتاپ می‌توانید F11 را بزنید.</p>}
    <button onClick={() => setStarted(true)}>شروع در پنجره</button>
  </main>;
}
