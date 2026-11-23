(function (root) {
  'use strict';

  if (typeof importScripts === 'function' && !(root.PBMouseGesturesShared && root.PBMouseGesturesShared.settings)) {
    importScripts('shared/gesture.js', 'shared/settings.js');
  }

  const settingsMod =
    typeof module !== 'undefined' && module.exports && typeof require === 'function'
      ? require('./shared/settings.js')
      : root.PBMouseGesturesShared.settings;

  function isSupportedSenderUrl(rawUrl) {
    if (typeof rawUrl !== 'string' || !rawUrl) return false;
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return false;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    if (host === 'chromewebstore.google.com') return false;
    if (host === 'chrome.google.com' && parsed.pathname.startsWith('/webstore')) return false;
    return true;
  }

  function isHistoryBoundaryError(err) {
    const msg = String((err && err.message) || err || '').toLowerCase();
    return msg.includes('history') || msg.includes('cannot find a') || msg.includes('no previous') || msg.includes('no next');
  }

  function createTabActionHandler(deps) {
    const tabsApi = deps.tabsApi;
    const extensionId = deps.extensionId;
    const allowedActions = deps.allowedActions || settingsMod.ALLOWED_TAB_ACTIONS;

    return async function handleMessage(message, sender) {
      if (!message || typeof message !== 'object' || message.type !== 'execute_tab_action') {
        return { status: 'rejected' };
      }
      if (typeof message.action !== 'string' || !allowedActions.has(message.action)) {
        return { status: 'rejected' };
      }
      if (!sender || sender.id !== extensionId || sender.frameId !== 0) {
        return { status: 'rejected' };
      }
      if (!sender.tab || typeof sender.tab.id !== 'number' || typeof sender.tab.windowId !== 'number') {
        return { status: 'rejected' };
      }
      const senderUrl = typeof sender.url === 'string' && sender.url ? sender.url : sender.tab.url;
      if (!isSupportedSenderUrl(senderUrl)) {
        return { status: 'rejected' };
      }

      const tabId = sender.tab.id;
      const windowId = sender.tab.windowId;

      try {
        switch (message.action) {
          case 'back': {
            try {
              await tabsApi.goBack(tabId);
              return { status: 'ok' };
            } catch (err) {
              if (isHistoryBoundaryError(err)) return { status: 'noop' };
              return { status: 'failed' };
            }
          }

          case 'forward': {
            try {
              await tabsApi.goForward(tabId);
              return { status: 'ok' };
            } catch (err) {
              if (isHistoryBoundaryError(err)) return { status: 'noop' };
              return { status: 'failed' };
            }
          }

          case 'newTab': {
            await tabsApi.create({ windowId, active: true });
            return { status: 'ok' };
          }

          case 'closeTab': {
            await tabsApi.remove(tabId);
            return { status: 'ok' };
          }

          case 'previousTab':
          case 'nextTab': {
            const windowTabs = await tabsApi.query({ windowId });
            if (!Array.isArray(windowTabs) || windowTabs.length === 0) {
              return { status: 'failed' };
            }
            const sorted = [...windowTabs].sort((a, b) => a.index - b.index);
            const currentPos = sorted.findIndex((t) => t.id === tabId);
            if (currentPos === -1) {
              return { status: 'failed' };
            }
            const targetPos = message.action === 'previousTab' ? currentPos - 1 : currentPos + 1;
            if (targetPos < 0 || targetPos >= sorted.length) {
              return { status: 'noop' };
            }
            await tabsApi.update(sorted[targetPos].id, { active: true });
            return { status: 'ok' };
          }

          case 'reload': {
            await tabsApi.reload(tabId, { bypassCache: false });
            return { status: 'ok' };
          }

          case 'hardReload': {
            await tabsApi.reload(tabId, { bypassCache: true });
            return { status: 'ok' };
          }

          case 'duplicateTab': {
            await tabsApi.duplicate(tabId);
            return { status: 'ok' };
          }

          case 'togglePinTab': {
            const tab = await tabsApi.get(tabId);
            if (!tab) return { status: 'failed' };
            await tabsApi.update(tabId, { pinned: !tab.pinned });
            return { status: 'ok' };
          }

          case 'toggleMuteTab': {
            const tab = await tabsApi.get(tabId);
            if (!tab) return { status: 'failed' };
            const isMuted = Boolean(tab.mutedInfo && tab.mutedInfo.muted);
            await tabsApi.update(tabId, { muted: !isMuted });
            return { status: 'ok' };
          }

          default:
            return { status: 'rejected' };
        }
      } catch {
        return { status: 'failed' };
      }
    };
  }

  // Chrome Extension Runtime Bootstrap
  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.tabs) {
    const handleAction = createTabActionHandler({
      tabsApi: chrome.tabs,
      extensionId: chrome.runtime.id,
      allowedActions: settingsMod.ALLOWED_TAB_ACTIONS
    });

    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (!message || message.type !== 'execute_tab_action') {
        return false;
      }
      handleAction(message, sender).then(sendResponse);
      return true;
    });

    if (chrome.action && chrome.action.onClicked) {
      chrome.action.onClicked.addListener(() => {
        chrome.runtime.openOptionsPage();
      });
    }
  }

  const exportsApi = Object.freeze({
    isSupportedSenderUrl,
    createTabActionHandler
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsApi;
  }
})(typeof globalThis !== 'undefined' ? globalThis : self);
