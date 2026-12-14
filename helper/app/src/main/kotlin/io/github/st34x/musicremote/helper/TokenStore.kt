package io.github.st34x.musicremote.helper

import android.content.Context
import io.github.st34x.musicremote.helper.core.Token

/**
 * Keeps the pairing token in app-private SharedPreferences (plain, not encrypted: EncryptedSharedPreferences
 * would need an extra dependency). Created on first use; [regenerate] replaces it.
 */
class TokenStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("bridge", Context.MODE_PRIVATE)

    @Synchronized
    fun get(): String {
        val existing = prefs.getString(KEY, null)
        if (Token.isWellFormed(existing)) return existing!!
        return regenerate()
    }

    @Synchronized
    fun regenerate(): String {
        val t = Token.generate()
        prefs.edit().putString(KEY, t).commit()
        return t
    }

    private companion object {
        const val KEY = "token"
    }
}
