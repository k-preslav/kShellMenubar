import React, { useState, useEffect } from 'react';
import './index.css';
import { createRoot } from 'react-dom/client';
import Menubar from './Menubar/Menubar';
import Flyout from './Flyout/Flyout';

const isFlyoutWindow = new URLSearchParams(window.location.search).has('flyout');

const App = () => {
  if (isFlyoutWindow) {
    return <Flyout />;
  }

  return <Menubar />;
};

const root = createRoot(document.getElementById('root'));
root.render(<App />);