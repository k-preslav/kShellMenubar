import { useEffect, useState } from 'react';
import './Flyout.css';
import WiFiFlyout from './Contents/WiFiFlyout';
import VolumeFlyout from './Contents/VolumeFlyout';
import BatteryFlyout from './Contents/BatteryFlyout';
import BrightnessFlyout from './Contents/BrightnessFlyout';
import AccountFlyout from './Contents/AccountFlyout';

function Flyout() {
  const [type, setType] = useState(null);
  const [animClass, setAnimClass] = useState('');

  useEffect(() => {
    window.electronAPI.onFlyoutType((t) => {
      setType(t);
      setAnimClass('');
      requestAnimationFrame(() => {
        setAnimClass('visible');
    });
    });
    window.electronAPI.onFlyoutContentVisible((payload) => {
      const visible = typeof payload === 'boolean' ? payload : payload?.visible;
      const immediate = typeof payload === 'object' && payload?.immediate;

      if (visible) {
        setAnimClass('visible');
        return;
      }

      setAnimClass(immediate ? 'suspended' : 'hidden');
    });
  }, []);

  const isVisible = animClass === 'visible';
  return (
    <div className={`flyout-content ${animClass}`}>
      {type === 'wifi' && <WiFiFlyout />}
      {type === 'volume' && <VolumeFlyout visible={isVisible} />}
      {type === 'battery' && <BatteryFlyout />}
      {type === 'brightness' && <BrightnessFlyout />}
      {type === 'account' && <AccountFlyout />}
    </div>
  );
}

export default Flyout;