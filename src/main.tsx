import React from 'react';
import ReactDOM from 'react-dom/client';
// Fonte servida pelo próprio Nico Task (sem Google Fonts): funciona offline e não entrega o IP de quem usa.
import '@fontsource-variable/plus-jakarta-sans';
import './styles.css';
import App from './App';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
