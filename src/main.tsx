import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { DetachedPanelApp } from './components/DetachedPanelApp';
import { getDetachedPanelFromUrl } from './utils/panelSync';
import './index.css';

const detachedPanel = getDetachedPanelFromUrl();

createRoot(document.getElementById('root')!).render(
  detachedPanel ? <DetachedPanelApp panel={detachedPanel} /> : <App />
);
