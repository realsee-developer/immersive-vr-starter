import { createRoot } from 'react-dom/client';
import { App } from './App';
import '../../styles.css';
createRoot(document.getElementById('app') ?? document.getElementById('root')!).render(<App />);
