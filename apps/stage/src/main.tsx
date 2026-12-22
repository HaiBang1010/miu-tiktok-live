import { connectCore, defaultCoreUrl } from '@miu/shared/ws-client';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { startClock, useStage } from './store';
import './styles.css';

const { apply, setSocket } = useStage.getState();
startClock();
connectCore({ url: defaultCoreUrl(), role: 'stage', onEvent: apply, onStatus: setSocket });

const root = document.getElementById('root');
if (!root) throw new Error('#root not found');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
