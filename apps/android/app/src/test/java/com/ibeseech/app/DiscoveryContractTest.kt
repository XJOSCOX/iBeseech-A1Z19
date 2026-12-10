package com.ibeseech.app

import com.ibeseech.app.core.network.client.HealthHttpClient
import com.ibeseech.app.feature.entry.AuthException
import com.ibeseech.app.feature.entry.AuthFailure
import com.ibeseech.app.feature.entry.DiscoveryCapabilities
import com.ibeseech.app.feature.entry.DiscoveryPage
import com.ibeseech.app.feature.entry.DiscoveryQuery
import com.ibeseech.app.feature.entry.GenuineVerification
import com.ibeseech.app.feature.entry.HttpEntryAuthApi
import com.ibeseech.app.feature.entry.canEditIdentityOnly
import com.ibeseech.app.feature.entry.discoveryCityLabel
import com.ibeseech.app.feature.entry.homeAreaLabel
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Locale

class DiscoveryContractTest {
    @Test
    fun profileCityOmitsStateInBothLocationFormats() {
        assertEquals("Mountain View", discoveryCityLabel("Mountain View, CA"))
        assertEquals("Pflugerville", discoveryCityLabel("Pflugerville (US-TX)"))
        assertEquals("Austin", discoveryCityLabel("Austin"))
    }

    @Test
    fun privateHomeAreaKeepsTheUsStateAndLocalizesCountryFallback() {
        assertEquals("Austin, TX", homeAreaLabel("Austin (US-TX)", Locale.US))
        assertEquals("Austin, TX", homeAreaLabel("Austin, TX", Locale.US))
        assertEquals("United States", homeAreaLabel("US", Locale.US))
        assertEquals("États-Unis", homeAreaLabel("US", Locale.FRANCE))
        assertEquals("Paris (FR-11)", homeAreaLabel("Paris (FR-11)", Locale.FRANCE))
    }

    @Test
    fun policyAndProjectionAllowPublishedChangesWithoutNewApk() {
        val json = Json { ignoreUnknownKeys = true }
        val capabilities =
            json.decodeFromString<DiscoveryCapabilities>(
                """{"revision":9,"tier":"gold","locationReady":true,"selectedLocations":[],"policy":{"status":"enabled","distance":{"bandsMiles":[10,50]},"savedFilters":{"free":0,"gold":3,"platinum":10},"paging":{"defaultSize":7,"maxSize":12},"profile":{"allowedFieldOrder":["nameAge","media","lookingFor"]},"location":{"maxSelected":{"free":0,"gold":1,"platinum":10}},"filters":[{"filterId":"relationshipIntentions","enabled":true,"allowedTiers":["gold"],"valueType":"selection","allowedValues":["marriage","exploring"],"selectionLimit":2}],"newSetting":{"enabled":true}}}""",
            )
        assertEquals(9, capabilities.revision)
        assertNull(capabilities.genuineVerification)
        assertEquals(GenuineVerification.Unverified, capabilities.copy(verificationLevel = 0).genuineVerification)
        assertEquals(GenuineVerification.PhotoAndVideo, capabilities.copy(verificationLevel = 1).genuineVerification)
        assertEquals(GenuineVerification.Identity, capabilities.copy(verificationLevel = 2).genuineVerification)
        assertNull(capabilities.copy(verificationLevel = 3).genuineVerification)
        assertEquals(7, capabilities.policy.paging.defaultSize)
        assertEquals(listOf("nameAge", "media", "lookingFor"), capabilities.policy.profile.allowedFieldOrder)
        assertEquals(1, capabilities.policy.location.maxSelected["gold"])
        assertEquals(
            listOf("marriage", "exploring"),
            capabilities.policy.filters
                .single()
                .allowedValues,
        )
        val page =
            json.decodeFromString<DiscoveryPage>(
                """{"revision":9,"nextCursor":null,"items":[{"id":"11111111-1111-1111-1111-111111111111","firstName":"Sam","age":28,"media":[],"commonGround":{"interests":["music"]},"identityVerified":false}]}""",
            )
        assertEquals("Sam", page.items.single().firstName)
        assertNull(page.items.single().location)
        assertNull(page.items.single().distanceWithinMiles)
        assertEquals(
            "music",
            page.items
                .single()
                .commonGround["interests"]
                ?.toString()
                ?.trim('[', ']', '"'),
        )
    }

    @Test
    fun verificationLossPreservesAnExistingChoiceButPreventsEnablingIt() {
        assertTrue(GenuineVerification.Unverified.canEditIdentityOnly(checked = true))
        assertFalse(GenuineVerification.Unverified.canEditIdentityOnly(checked = false))
        assertTrue(GenuineVerification.PhotoAndVideo.canEditIdentityOnly(checked = false))
        assertTrue(GenuineVerification.Identity.canEditIdentityOnly(checked = false))
    }

    @Test
    fun queryUsesMemberBearerAndServerSideFilter() =
        runBlocking<Unit> {
            val client =
                OkHttpClient
                    .Builder()
                    .addInterceptor { chain ->
                        val request = chain.request()
                        assertEquals("/auth/discovery/query", request.url.encodedPath)
                        assertEquals("Bearer synthetic-access", request.header("Authorization"))
                        assertEquals("POST", request.method)
                        val body = okio.Buffer().also { request.body?.writeTo(it) }.readUtf8()
                        assertTrue(body.contains("\"datingCategory\":\"woman\""))
                        Response
                            .Builder()
                            .request(request)
                            .protocol(Protocol.HTTP_1_1)
                            .code(200)
                            .message("OK")
                            .body("""{"revision":1,"items":[],"nextCursor":null}""".toResponseBody("application/json".toMediaType()))
                            .build()
                    }.build()
            val api = HttpEntryAuthApi("https://fixture.example.test/".toHttpUrl(), client)
            val page = api.discoveryQuery("synthetic-access", DiscoveryQuery(filters = mapOf("datingCategory" to JsonPrimitive("woman"))))
            assertTrue(page.items.isEmpty())
        }

    @Test
    fun feedAndDetailRequestsSendRequiredEmptyFilters() =
        runBlocking<Unit> {
            val requestBodies = mutableListOf<JsonObject>()
            val client =
                OkHttpClient
                    .Builder()
                    .addInterceptor { chain ->
                        val request = chain.request()
                        val body = okio.Buffer().also { request.body?.writeTo(it) }.readUtf8()
                        requestBodies.add(Json.decodeFromString<JsonObject>(body))
                        Response
                            .Builder()
                            .request(request)
                            .protocol(Protocol.HTTP_1_1)
                            .code(200)
                            .message("OK")
                            .body("""{"revision":1,"items":[],"nextCursor":null}""".toResponseBody("application/json".toMediaType()))
                            .build()
                    }.build()
            val api = HttpEntryAuthApi("https://fixture.example.test/".toHttpUrl(), client)
            val detailId = "11111111-1111-1111-1111-111111111111"
            api.discoveryQuery("synthetic-access", DiscoveryQuery(filters = emptyMap()))
            api.discoveryQuery("synthetic-access", DiscoveryQuery(filters = emptyMap(), pageSize = 1, detailId = detailId))

            assertEquals(
                listOf("""{"filters":{}}""", """{"filters":{},"pageSize":1,"detailId":"$detailId"}""")
                    .map { Json.decodeFromString<JsonObject>(it) },
                requestBodies,
            )
        }

    @Test
    fun discoveryPhotosUseSeparateTrustedStorageWithoutTheMemberBearer() =
        runBlocking<Unit> {
            val origin = "https://api.example.test/".toHttpUrl()
            var storageUrl = "https://fixture.storage.supabase.co/storage/v1/s3/test/photo.jpg"
            val bytes = ByteArray(32_768) { 42 }
            var storageRequests = 0
            var downloadStatus = 200
            var apiGrant = false

            fun download(chain: okhttp3.Interceptor.Chain): Response {
                storageRequests++
                val request = chain.request()
                if (apiGrant) {
                    assertEquals(origin.resolve(storageUrl), request.url)
                    assertEquals("Bearer synthetic-access", request.header("Authorization"))
                } else {
                    assertEquals(storageUrl, request.url.toString())
                    assertNull(request.header("Authorization"))
                }
                assertEquals("GET", request.method)
                return Response
                    .Builder()
                    .request(request)
                    .protocol(Protocol.HTTP_1_1)
                    .code(downloadStatus)
                    .message("OK")
                    .body(
                        if (downloadStatus == 401) {
                            """{"statusCode":401,"code":"AUTHENTICATION_REQUIRED","messageKey":"error.authentication_required"}"""
                                .toResponseBody("application/json".toMediaType())
                        } else {
                            bytes.toResponseBody("image/jpeg".toMediaType())
                        },
                    ).build()
            }

            val apiClient =
                HealthHttpClient
                    .builder(origin)
                    .addInterceptor { chain ->
                        val request = chain.request()
                        if (request.url.encodedPath != "/auth/discovery/media") {
                            check(apiGrant)
                            return@addInterceptor download(chain)
                        }
                        assertEquals("Bearer synthetic-access", request.header("Authorization"))
                        Response
                            .Builder()
                            .request(request)
                            .protocol(Protocol.HTTP_1_1)
                            .code(200)
                            .message("OK")
                            .body(
                                """{"url":"$storageUrl","expiresInSeconds":60}"""
                                    .toResponseBody("application/json".toMediaType()),
                            ).build()
                    }.build()
            val mediaClient = OkHttpClient.Builder().addInterceptor(::download).build()
            val api = HttpEntryAuthApi(origin, apiClient, mediaClient)

            assertArrayEquals(bytes, api.discoveryPhoto("synthetic-access", "member", "media", null)?.bytes)
            storageUrl = "https://unapproved.example.test/photo.jpg"
            val denied =
                expectAuthFailure {
                    api.discoveryPhoto("synthetic-access", "member", "media", null)
                }
            assertEquals(AuthFailure.Invalid, denied.reason)
            assertEquals(1, storageRequests)
            apiGrant = true
            storageUrl = "/auth/discovery/content/11111111-1111-1111-1111-111111111111"
            assertArrayEquals(bytes, api.discoveryPhoto("synthetic-access", "member", "media", null)?.bytes)
            assertEquals(2, storageRequests)
            storageUrl = "https://unapproved.example.test/auth/discovery/content/11111111-1111-1111-1111-111111111111"
            expectAuthFailure { api.discoveryPhoto("synthetic-access", "member", "media", null) }
            assertEquals(2, storageRequests)

            storageUrl = "/auth/discovery/content/11111111-1111-1111-1111-111111111111"
            downloadStatus = 503
            val unavailable =
                expectAuthFailure {
                    api.discoveryPhoto("synthetic-access", "member", "media", null)
                }
            assertEquals(AuthFailure.Unavailable, unavailable.reason)
            downloadStatus = 403
            assertNull(api.discoveryPhoto("synthetic-access", "member", "media", null))
            downloadStatus = 401
            val sessionRejected =
                expectAuthFailure {
                    api.discoveryPhoto("synthetic-access", "member", "media", null)
                }
            assertEquals(AuthFailure.Denied, sessionRejected.reason)
            storageUrl = "https://fixture.storage.supabase.co/storage/v1/s3/test/photo.jpg"
            apiGrant = false
            assertNull(api.discoveryPhoto("synthetic-access", "member", "media", null))
            assertEquals(6, storageRequests)
        }

    @Test
    fun onlyCanonicalMediaNotFoundRequiresAVisibilityRecheck() =
        runBlocking {
            val origin = "https://api.example.test/".toHttpUrl()
            var grantStatus = 404
            var mediaStatus = 404
            var mediaType = "application/json"
            val missing = """{"statusCode":404,"code":"RESOURCE_NOT_FOUND","messageKey":"error.resource_not_found"}"""
            var grantBody = missing
            var mediaBody = missing
            val client =
                HealthHttpClient
                    .builder(origin)
                    .addInterceptor { chain ->
                        val path = chain.request().url.encodedPath
                        if (path == "/auth/discovery/content/lease") {
                            return@addInterceptor Response
                                .Builder()
                                .request(chain.request())
                                .protocol(Protocol.HTTP_1_1)
                                .code(mediaStatus)
                                .message("Fixture")
                                .body(mediaBody.toResponseBody(mediaType.toMediaType()))
                                .build()
                        }
                        val payload =
                            if (grantStatus == 200) {
                                """{"id":"photo","url":"/auth/discovery/content/lease","expiresInSeconds":60}"""
                            } else {
                                grantBody
                            }
                        Response
                            .Builder()
                            .request(chain.request())
                            .protocol(Protocol.HTTP_1_1)
                            .code(grantStatus)
                            .message("Fixture")
                            .body(payload.toResponseBody("application/json".toMediaType()))
                            .build()
                    }.build()
            val api = HttpEntryAuthApi(origin, client)

            suspend fun read() = api.discoveryPhoto("fixture-access", "member", "photo", null)

            assertEquals(AuthFailure.DiscoveryMediaUnavailable, expectAuthFailure { read() }.reason)
            grantBody = """{"statusCode":404,"code":"RESOURCE_NOT_FOUND","messageKey":"wrong"}"""
            assertEquals(AuthFailure.Invalid, expectAuthFailure { read() }.reason)
            grantStatus = 429
            assertEquals(AuthFailure.RateLimited, expectAuthFailure { read() }.reason)

            grantStatus = 200
            assertEquals(AuthFailure.DiscoveryMediaUnavailable, expectAuthFailure { read() }.reason)
            mediaBody = "Unrecognized error"
            mediaType = "text/plain"
            assertNull(read())
            mediaStatus = 503
            assertEquals(AuthFailure.Unavailable, expectAuthFailure { read() }.reason)
        }

    @Test
    fun remoteMediaGrantCarriesSelectedDiscoveryLocation() =
        runBlocking<Unit> {
            val client =
                OkHttpClient
                    .Builder()
                    .addInterceptor { chain ->
                        val request = chain.request()
                        assertEquals("/auth/discovery/media", request.url.encodedPath)
                        val body = okio.Buffer().also { request.body?.writeTo(it) }.readUtf8()
                        assertTrue(body.contains("\"selectedSlot\":2"))
                        Response
                            .Builder()
                            .request(request)
                            .protocol(Protocol.HTTP_1_1)
                            .code(200)
                            .message("OK")
                            .body(
                                """{"url":"https://fixture.storage.supabase.co/video","expiresInSeconds":60}"""
                                    .toResponseBody("application/json".toMediaType()),
                            ).build()
                    }.build()
            val api = HttpEntryAuthApi("https://fixture.example.test/".toHttpUrl(), client)
            val grant = api.discoveryMediaGrant("synthetic-access", "member", "media", 2)
            assertEquals(60, grant.expiresInSeconds)
        }
}
