import React, { useEffect, useState } from 'react';
import { Battery1020Regular } from '@fluentui/react-icons';

function BatteryFlyout() {
  const [battery, setBattery] = useState({ percent: null, status: null });

  useEffect(() => {
    const unsubscribe = window.electronAPI.onBatteryUpdate((info) => {
      setBattery(info);
    });

    window.electronAPI.getBatteryInfo().then(setBattery);

    return () => unsubscribe();
  }, []);

  return (
    <div>
      <h2>Battery</h2>
      <div style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Battery1020Regular style={{ width: 20, height: 20 }} />
        <p style={{ fontSize: '13px' }}>
          {battery.percent !== null ? `${battery.percent}%` : ''}
        </p>
      </div>
    </div>
  );
}

export default BatteryFlyout;