package io.github.st34x.musicremote.helper

import android.service.notification.NotificationListenerService

/**
 * Intentionally empty. Notification access for this component is what makes
 * MediaSessionManager.getActiveSessions(ComponentName) allowed; no notification is ever read.
 */
class MediaListenerService : NotificationListenerService()
