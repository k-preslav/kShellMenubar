import React, { useEffect, useState, useRef } from 'react';
import { Speaker224Regular, SpeakerMute24Regular } from '@fluentui/react-icons';

// 1. Separate the Slider into its own component so it can manage its own local drag state
const VolumeItem = ({ item, isMaster = false, onVolumeChange, onToggleMute }) => {
  // Keep local state for smooth dragging
  const [localVolume, setLocalVolume] = useState(item.volume);
  const [isDragging, setIsDragging] = useState(false);

  // Sync with external state ONLY when not dragging
  useEffect(() => {
    if (!isDragging) {
      setLocalVolume(item.volume);
    }
  }, [item.volume, isDragging]);

  const handleSliderChange = (e) => {
    const newVol = parseInt(e.target.value, 10);
    setLocalVolume(newVol); // Update UI instantly
    onVolumeChange(newVol); // Tell backend to update, but don't wait for it
  };

  return (
    <div className={`volume-item ${isMaster ? 'master' : ''} ${item.isImportant ? 'important' : ''}`}>
      <div className='volume-info'>
        <div className='app-identity'>
          {item.icon ? (
            <img src={item.icon} className='app-icon' alt='' />
          ) : (
            <div className='app-icon-placeholder' />
          )}
          <span className='app-name'>{isMaster ? 'System Master' : (item.name || item.appName)}</span>
        </div>
        <div className='volume-header-right'>
          <span className='volume-percent'>{localVolume}%</span>
        </div>
      </div>
      <div className='volume-control'>
        <button
          className='mute-button'
          onClick={onToggleMute}
          style={{ WebkitAppRegion: 'no-drag' }}
        >
          {item.mute || localVolume === 0 ?
            <SpeakerMute24Regular /> : <Speaker224Regular />
          }
        </button>
        <div className='slider-wrapper'>
          <input
            type='range'
            className='volume-slider'
            min='0'
            max='100'
            value={localVolume}
            onPointerDown={() => setIsDragging(true)}
            onPointerUp={() => setIsDragging(false)}
            // Use onInput for real-time slider dragging instead of onChange
            onInput={handleSliderChange}
            style={{ WebkitAppRegion: 'no-drag' }}
          />
        </div>
      </div>
    </div>
  );
};

function VolumeFlyout({ visible }) {
  const [sessions, setSessions] = useState([]);
  const [master, setMaster] = useState({ volume: 50, mute: false });

  const updateSessions = async () => {
    try {
      const data = await window.electronAPI.getAudioSessions();
      if (data.master) setMaster(data.master);
      setSessions(data.sessions || []);
    } catch (err) {
      console.error('Failed to get audio sessions:', err);
    }
  };

  useEffect(() => {
    if (visible) {
      updateSessions();
    }
  }, [visible]);

  const handleMasterVolumeChange = (newVolume) => {
    const parsedVolume = parseInt(newVolume, 10);
    setMaster(prev => ({ ...prev, volume: parsedVolume }));
    window.electronAPI.setMasterVolume(parsedVolume);
  };

  const handleToggleMasterMute = () => {
    setMaster(prev => ({ ...prev, mute: !prev.mute }));
    window.electronAPI.toggleMasterMute();
  };

  const handleVolumeChange = (appName, newVolume) => {
    const parsedVolume = parseInt(newVolume, 10);
    setSessions(prev => prev.map(s =>
      s.appName === appName ? { ...s, volume: parsedVolume } : s
    ));
    window.electronAPI.setAppVolume(appName, parsedVolume);
  };

  const handleToggleMute = (appName) => {
    setSessions(prev => prev.map(s =>
      s.appName === appName ? { ...s, mute: !s.mute } : s
    ));
    window.electronAPI.toggleAppMute(appName);
  };

  return (
    <div className='volume-flyout'>
      <h2>Volume</h2>
      <div className='volume-mixer'>
        <VolumeItem
          item={master}
          isMaster={true}
          onVolumeChange={handleMasterVolumeChange}
          onToggleMute={handleToggleMasterMute}
        />
        <div className='divider' />
        {sessions.length === 0 ? (
          <p style={{ opacity: 0.5, textAlign: 'center', padding: '10px' }}>No active apps playing sound</p>
        ) : (
          sessions.map((session) => (
            <VolumeItem
              key={session.appName}
              item={session}
              onVolumeChange={(val) => handleVolumeChange(session.appName, val)}
              onToggleMute={() => handleToggleMute(session.appName)}
            />
          ))
        )}
      </div>
    </div>
  );
}

export default VolumeFlyout;