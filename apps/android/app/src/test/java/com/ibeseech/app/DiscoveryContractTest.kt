package com.ibeseech.app

import com.ibeseech.app.feature.entry.DiscoveryCapabilities
import com.ibeseech.app.feature.entry.DiscoveryPage
import com.ibeseech.app.feature.entry.DiscoveryQuery
import com.ibeseech.app.feature.entry.HttpEntryAuthApi
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DiscoveryContractTest {
    @Test
    fun policyAndProjectionAllowPublishedChangesWithoutNewApk() {
        val json = Json { ignoreUnknownKeys = true }
        val capabilities =
            json.decodeFromString<DiscoveryCapabilities>(
                """{"revision":9,"tier":"gold","locationReady":true,"selectedLocations":[],"policy":{"paging":{"defaultSize":7,"maxSize":12},"filters":[{"filterId":"relationshipIntentions","enabled":true,"allowedTiers":["gold"],"valueType":"selection","allowedValues":["marriage","exploring"],"selectionLimit":2}],"newSetting":{"enabled":true}}}""",
            )
        assertEquals(9, capabilities.revision)
        assertEquals(7, capabilities.policy.paging.defaultSize)
        assertEquals(
            listOf("marriage", "exploring"),
            capabilities.policy.filters
                .single()
                .allowedValues,
        )
        val page =
            json.decodeFromString<DiscoveryPage>(
                """{"revision":9,"nextCursor":null,"items":[{"id":"11111111-1111-1111-1111-111111111111","firstName":"Sam","age":28,"media":[],"identityVerified":false}]}""",
            )
        assertEquals("Sam", page.items.single().firstName)
        assertNull(page.items.single().location)
        assertNull(page.items.single().distanceWithinMiles)
    }

    @Test
    fun queryUsesMemberBearerAndServerSideFilter() {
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
}
