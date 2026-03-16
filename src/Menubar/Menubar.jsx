import React from 'react'
import './Menubar.css'

import { Battery1016Regular, BrightnessHigh20Regular, Speaker116Regular, Wifi120Filled } from '@fluentui/react-icons';

function Menubar() {
  const user = window.electronAPI.username;

  const handleFlyout = (type) => {
    window.electronAPI.openFlyout(type);
  };

  const [time, setTime] = React.useState(new Date());

  React.useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);


  return (
    <div className='menubar'>
      <div className='menubar-content'>
        <button className='menubar-button' onClick={() => handleFlyout('account')}>{user}</button>
        <div className='menubar-right'>
          <div className='menubar-icons'>
            <button className='menubar-button icon-button' onClick={() => handleFlyout('brightness')}>
              <BrightnessHigh20Regular className='menubar-icon brightness-icon' />
            </button>
            <button className='menubar-button icon-button' onClick={() => handleFlyout('wifi')}>
              <Wifi120Filled className='menubar-icon' />
            </button>
            <button className='menubar-button icon-button' onClick={() => handleFlyout('volume')}>
              <Speaker116Regular className='menubar-icon volume-icon' />
            </button>
            <button className='menubar-button icon-button' onClick={() => handleFlyout('battery')}>
              <Battery1016Regular className='menubar-icon battery-icon' />
            </button>
          </div>
          <button className='menubar-button time'>{time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</button>
        </div>
      </div>
    </div>
  );
}
export default Menubar