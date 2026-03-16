import React from 'react'
import { Battery1020Regular } from '@fluentui/react-icons';

function AccountFlyout() {
  return (
    <div>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
        <button>Settings</button>
        <button>Task Manager</button>
        <button>Log Out</button>
        <button>Restart</button>
        <button>Shut Down</button>
      </div>
    </div>
  )
}

export default AccountFlyout