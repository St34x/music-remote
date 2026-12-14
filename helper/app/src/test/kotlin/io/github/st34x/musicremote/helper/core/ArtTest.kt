package io.github.st34x.musicremote.helper.core

import android.media.MediaMetadata
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Random

class ArtTest {
    private val jpegBytes = ByteArray(2000) { (it * 7).toByte() }

    // ---- selection order -------------------------------------------------------------------

    @Test
    fun keysAreTheMediaMetadataKeysInTheDesignedOrder() {
        // The constants are inlined at compile time, so this runs without Android classes.
        assertEquals(
            listOf(
                MediaMetadata.METADATA_KEY_ALBUM_ART,
                MediaMetadata.METADATA_KEY_ART,
                MediaMetadata.METADATA_KEY_DISPLAY_ICON,
            ),
            ArtSources.BITMAP_ORDER,
        )
        assertEquals(
            listOf(
                MediaMetadata.METADATA_KEY_ALBUM_ART_URI,
                MediaMetadata.METADATA_KEY_ART_URI,
                MediaMetadata.METADATA_KEY_DISPLAY_ICON_URI,
            ),
            ArtSources.URI_ORDER,
        )
    }

    @Test
    fun albumArtWinsOverArtOverDisplayIcon() {
        val all = mapOf(ArtSources.ALBUM_ART to "album", ArtSources.ART to "art", ArtSources.DISPLAY_ICON to "icon")
        assertEquals(ArtSources.ALBUM_ART to "album", ArtSources.pickBitmap({ all[it] }))
        val noAlbum = all - ArtSources.ALBUM_ART
        assertEquals(ArtSources.ART to "art", ArtSources.pickBitmap({ noAlbum[it] }))
        val iconOnly = mapOf(ArtSources.DISPLAY_ICON to "icon")
        assertEquals(ArtSources.DISPLAY_ICON to "icon", ArtSources.pickBitmap({ iconOnly[it] }))
        assertNull(ArtSources.pickBitmap<String>({ null }))
    }

    @Test
    fun unusableBitmapIsSkippedForTheNextKey() {
        val all = mapOf(ArtSources.ALBUM_ART to "", ArtSources.ART to "art")
        assertEquals(ArtSources.ART to "art", ArtSources.pickBitmap({ all[it] }, { it.isNotEmpty() }))
        assertNull(ArtSources.pickBitmap({ all[it] }, { false }))
    }

    @Test
    fun onlyContentUrisAreEverOpened() {
        assertTrue(ArtSources.isOpenableUri("content://media/external/audio/albumart/5"))
        assertTrue(ArtSources.isOpenableUri("CONTENT://x/y"))
        assertFalse(ArtSources.isOpenableUri("https://example.com/a.jpg"))
        assertFalse(ArtSources.isOpenableUri("http://example.com/a.jpg"))
        assertFalse(ArtSources.isOpenableUri("file:///sdcard/a.jpg"))
        assertFalse(ArtSources.isOpenableUri("android.resource://p/1"))
        assertFalse(ArtSources.isOpenableUri(""))
        assertFalse(ArtSources.isOpenableUri(null))
        val m = mapOf(
            ArtSources.ALBUM_ART_URI to "https://example.com/a.jpg",
            ArtSources.ART_URI to "content://p/art",
            ArtSources.DISPLAY_ICON_URI to "content://p/icon",
        )
        assertEquals(ArtSources.ART_URI to "content://p/art", ArtSources.pickUri { m[it] })
        assertNull(ArtSources.pickUri { if (it == ArtSources.ALBUM_ART_URI) "https://example.com/a.jpg" else null })
    }

    // ---- downscale bounds --------------------------------------------------------------------

    @Test
    fun smallImagesAreNeverEnlarged() {
        assertEquals(300 to 200, ArtScale.fit(300, 200))
        assertEquals(512 to 512, ArtScale.fit(512, 512))
        assertEquals(1 to 1, ArtScale.fit(1, 1))
    }

    @Test
    fun longSideBecomes512AndAspectIsKept() {
        assertEquals(512 to 512, ArtScale.fit(1400, 1400))
        assertEquals(512 to 256, ArtScale.fit(2000, 1000))
        assertEquals(256 to 512, ArtScale.fit(1000, 2000))
        assertEquals(512 to 288, ArtScale.fit(1920, 1080))
        assertEquals(1 to 512, ArtScale.fit(1, 5000))
        assertEquals(512 to 1, ArtScale.fit(5000, 1))
        assertEquals(384 to 192, ArtScale.fit(2000, 1000, 384))
    }

    @Test
    fun boundsHoldForRandomSizes() {
        val rnd = Random(42)
        repeat(2000) {
            val w = 1 + rnd.nextInt(6000)
            val h = 1 + rnd.nextInt(6000)
            val (fw, fh) = ArtScale.fit(w, h)
            assertTrue("$w x $h -> $fw x $fh", fw in 1..ArtScale.MAX_SIDE && fh in 1..ArtScale.MAX_SIDE)
            assertTrue(fw <= w && fh <= h)
            if (maxOf(w, h) > ArtScale.MAX_SIDE) assertEquals(ArtScale.MAX_SIDE, maxOf(fw, fh))
        }
    }

    @Test
    fun degenerateSizesGiveOnePixel() {
        assertEquals(1 to 1, ArtScale.fit(0, 100))
        assertEquals(1 to 1, ArtScale.fit(-5, 7))
    }

    // ---- 512 KB cap --------------------------------------------------------------------------

    @Test
    fun capIs512KbExactly() {
        assertEquals(512 * 1024, ArtImage.MAX_BYTES)
        assertNotNull(ArtImage.of(ByteArray(ArtImage.MAX_BYTES), ArtImage.JPEG))
        assertNull(ArtImage.of(ByteArray(ArtImage.MAX_BYTES + 1), ArtImage.JPEG))
        assertNull(ArtImage.of(ByteArray(0), ArtImage.JPEG))
        assertNull(ArtImage.of(jpegBytes, "image/gif"))
    }

    @Test
    fun ladderStepsDownUntilItFitsAndNeverExceedsTheCap() {
        val tried = mutableListOf<Triple<Int, Int, Boolean>>()
        // Pretends every encode at 512 px is too big (600 KB) and smaller sizes fit.
        val img =
            ArtLadder.encode(false) { side, q, png ->
                tried += Triple(side, q, png)
                ByteArray(if (side >= 512) 600 * 1024 else 100 * 1024)
            }
        assertNotNull(img)
        assertTrue(img!!.bytes.size <= ArtImage.MAX_BYTES)
        assertEquals(ArtImage.JPEG, img.mime)
        assertEquals(Triple(512, 85, false), tried.first())
        assertEquals(384, tried.last().first)
        assertTrue(tried.all { it.first <= ArtScale.MAX_SIDE && !it.third })
    }

    @Test
    fun ladderGivesNullWhenNothingFits() {
        var calls = 0
        val img = ArtLadder.encode(false) { _, _, _ -> calls++; ByteArray(ArtImage.MAX_BYTES + 1) }
        assertNull(img)
        assertEquals(ArtLadder.JPEG_STEPS.size, calls)
        assertNull(ArtLadder.encode(false) { _, _, _ -> null })
        assertNull(ArtLadder.encode(true) { _, _, _ -> null })
    }

    @Test
    fun jpegAtQuality85And512PxIsTheFirstTryAndTransparencyUsesPngFirst() {
        val opaque = mutableListOf<Triple<Int, Int, Boolean>>()
        val a = ArtLadder.encode(false) { s, q, p -> opaque += Triple(s, q, p); jpegBytes }
        assertEquals(listOf(Triple(512, 85, false)), opaque)
        assertEquals(ArtImage.JPEG, a!!.mime)

        val alpha = mutableListOf<Boolean>()
        val b = ArtLadder.encode(true) { _, _, p -> alpha += p; jpegBytes }
        assertEquals(listOf(true), alpha)
        assertEquals(ArtImage.PNG, b!!.mime)
    }

    @Test
    fun hugePngFallsBackToJpeg() {
        val seen = mutableListOf<Boolean>()
        val img =
            ArtLadder.encode(true) { _, _, png ->
                seen += png
                if (png) ByteArray(ArtImage.MAX_BYTES + 1) else jpegBytes
            }
        assertEquals(ArtImage.JPEG, img!!.mime)
        assertEquals(ArtLadder.PNG_STEPS.size, seen.count { it })
        assertEquals(1, seen.count { !it })
    }

    // ---- artId -------------------------------------------------------------------------------

    @Test
    fun artIdIsShortHexAndFollowsTheBytes() {
        val a = ArtImage.of(jpegBytes, ArtImage.JPEG)!!
        assertTrue(a.id, Regex("[0-9a-f]{12}").matches(a.id))
        assertEquals(a.id, ArtImage.of(jpegBytes.copyOf(), ArtImage.JPEG)!!.id)
        val other = jpegBytes.copyOf().also { it[10] = (it[10] + 1).toByte() }
        assertNotEquals(a.id, ArtImage.of(other, ArtImage.JPEG)!!.id)
    }

    @Test
    fun artIdChangesInStateWhenTheImageChanges() {
        val a = ArtImage.of(jpegBytes, ArtImage.JPEG)!!
        val b = ArtImage.of(ByteArray(2000) { 5 }, ArtImage.JPEG)!!
        val ids = listOf(a, b, null).map { Json.parseFlatObject(BridgeState(1, PlayState.PLAYING, artId = it?.id).toJson())!!["artId"] }
        assertEquals(listOf<Any?>(a.id, b.id, null), ids)
    }

    // ---- per-track cache ---------------------------------------------------------------------

    @Test
    fun cacheRecomputesOnlyWhenTheKeyChanges() {
        val cache = ArtCache()
        var loads = 0
        val a = ArtImage.of(jpegBytes, ArtImage.JPEG)
        val b = ArtImage.of(ByteArray(10) { 1 }, ArtImage.PNG)
        assertSame(a, cache.lookup("track1") { loads++; a })
        assertSame(a, cache.lookup("track1") { loads++; b })
        assertEquals(1, loads)
        assertSame(a, cache.current())
        assertSame(b, cache.lookup("track2") { loads++; b })
        assertEquals(2, loads)
        assertSame(b, cache.current())
    }

    @Test
    fun cacheRemembersNoArtAndDropsTheImageWithoutASession() {
        val cache = ArtCache()
        var loads = 0
        assertNull(cache.lookup("t") { loads++; null })
        assertNull(cache.lookup("t") { loads++; null })
        assertEquals(1, loads)
        assertTrue(cache.has("t"))
        val a = ArtImage.of(jpegBytes, ArtImage.JPEG)
        cache.lookup("u") { a }
        assertNull(cache.lookup(null) { a })
        assertNull(cache.current())
        assertFalse(cache.has("u"))
        cache.lookup("v") { a }
        cache.clear()
        assertNull(cache.current())
    }

    // ---- slow load outside the lock: claim / store ---------------------------------------------

    @Test
    fun aClaimedKeyIsLoadedByOneCallerAndStoredWhileCurrent() {
        val cache = ArtCache()
        val a = ArtImage.of(jpegBytes, ArtImage.JPEG)
        assertTrue(cache.claim("k"))
        assertFalse(cache.claim("k")) // someone is loading it already
        assertFalse(cache.has("k"))
        assertNull(cache.current())
        assertTrue(cache.store("k", a))
        assertTrue(cache.has("k"))
        assertSame(a, cache.current())
        assertFalse(cache.claim("k")) // ready: nothing to load
    }

    @Test
    fun aResultForAStaleKeyIsDiscarded() {
        val cache = ArtCache()
        val old = ArtImage.of(jpegBytes, ArtImage.JPEG)
        val fresh = ArtImage.of(ByteArray(10) { 1 }, ArtImage.PNG)
        assertTrue(cache.claim("track1")) // loader for track1 hangs ...
        assertTrue(cache.claim("track2")) // ... the track changes meanwhile
        assertTrue(cache.store("track2", fresh))
        assertFalse(cache.store("track1", old)) // the late result must not replace the new track's art
        assertFalse(cache.has("track1"))
        assertSame(fresh, cache.current())
        cache.clear() // no session: whatever is still loading is stale too
        assertFalse(cache.store("track2", fresh))
        assertNull(cache.current())
    }

    @Test
    fun aLoadFinishingAfterTheKeyChangedOnAnotherThreadIsDiscarded() {
        val cache = ArtCache()
        val old = ArtImage.of(jpegBytes, ArtImage.JPEG)
        val fresh = ArtImage.of(ByteArray(10) { 1 }, ArtImage.PNG)
        val loading = java.util.concurrent.CountDownLatch(1)
        val go = java.util.concurrent.CountDownLatch(1)
        var stored: Boolean? = null
        val slow = Thread {
            if (cache.claim("track1")) {
                loading.countDown()
                go.await() // a content provider that answers late
                stored = cache.store("track1", old)
            }
        }
        slow.start()
        assertTrue(loading.await(5, java.util.concurrent.TimeUnit.SECONDS))
        // the cache is not blocked by the slow loader: another caller moves on to the next track
        assertTrue(cache.claim("track2"))
        assertTrue(cache.store("track2", fresh))
        go.countDown()
        slow.join(5000)
        assertEquals(false, stored)
        assertSame(fresh, cache.current())
        assertTrue(cache.has("track2"))
    }

    @Test
    fun aReleasedClaimCanBeTriedAgainAndRetainDropsOnlyStaleArt() {
        val cache = ArtCache()
        val a = ArtImage.of(jpegBytes, ArtImage.JPEG)
        assertTrue(cache.claim("k"))
        cache.release("k")
        assertFalse(cache.has("k"))
        assertTrue(cache.claim("k"))
        assertTrue(cache.store("k", a))
        cache.retain("k")
        assertSame(a, cache.current())
        cache.retain("other")
        assertNull(cache.current())
        assertFalse(cache.has("k"))
    }

    // ---- /v1/art through the handler ---------------------------------------------------------

    @Test
    fun artNeedsTheToken() {
        val backend = FakeBackend().also { it.artImage = ArtImage.of(jpegBytes, ArtImage.JPEG) }
        val h = handlerFor(backend)
        for (req in listOf(get("/v1/art", token = null), get("/v1/art", token = "wrong"), get("/v1/art", token = null, query = mapOf("t" to "wrong")))) {
            val r = h.handle(req)
            assertEquals(401, r.status)
            assertNull(r.bytes)
            assertEquals("{\"ok\":false,\"error\":\"unauthorized\"}", r.body)
        }
    }

    @Test
    fun artWithHeaderOrQueryTokenGivesTheImage() {
        val img = ArtImage.of(jpegBytes, ArtImage.JPEG)!!
        val h = handlerFor(FakeBackend().also { it.artImage = img })
        for (req in listOf(get("/v1/art"), get("/v1/art", token = null, query = mapOf("t" to TOKEN)), get("/v1/art/"))) {
            val r = h.handle(req)
            assertEquals(200, r.status)
            assertArrayEquals(jpegBytes, r.bytes)
            assertEquals("image/jpeg", r.contentType)
            assertEquals("no-store", r.headers["Cache-Control"])
            assertEquals("*", r.headers["Access-Control-Allow-Origin"])
        }
        val png = ArtImage.of(jpegBytes, ArtImage.PNG)!!
        assertEquals("image/png", handlerFor(FakeBackend().also { it.artImage = png }).handle(get("/v1/art")).contentType)
    }

    @Test
    fun artIs404WhenThereIsNone() {
        val r = handlerFor(FakeBackend()).handle(get("/v1/art"))
        assertEquals(404, r.status)
        assertNull(r.bytes)
        assertEquals("{\"ok\":false,\"error\":\"no-art\"}", r.body)
        assertEquals("no-store", r.headers["Cache-Control"])
        assertEquals("*", r.headers["Access-Control-Allow-Origin"])
    }

    @Test
    fun artIsGetOnly() {
        val r = handlerFor(FakeBackend()).handle(post("/v1/art", "{}"))
        assertEquals(405, r.status)
        assertEquals("GET, OPTIONS", r.headers["Allow"])
        assertEquals(204, handlerFor(FakeBackend()).handle(ApiRequest("OPTIONS", "/v1/art")).status)
    }
}
