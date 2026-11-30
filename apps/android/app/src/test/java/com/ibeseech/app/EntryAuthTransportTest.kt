package com.ibeseech.app

import com.ibeseech.app.feature.entry.AuthException
import com.ibeseech.app.feature.entry.AuthFailure
import com.ibeseech.app.feature.entry.HttpEntryAuthApi
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class EntryAuthTransportTest {
    private val origin = "https://fixture.example.test/".toHttpUrl()
    private val allOff = """{"email":false,"facebook":false,"google":false,"phone":false,"publicRegistrationAvailable":false}"""

    @Test
    fun availabilityRequiresAllRealBooleans() {
        val valid =
            transport(allOff) {
                assertEquals("GET", it.method)
                assertEquals("/auth/availability", it.url.encodedPath)
            }
        assertFalse(valid.availability().email)
        assertTrue(transport(allOff.replace("\"email\":false", "\"email\":true")).availability().email)
        for (payload in listOf("{}", "{", allOff.replace("false", "\"false\""), allOff.replace("false", "null"))) {
            val failure = assertThrows(AuthException::class.java) { transport(payload).availability() }
            assertEquals(AuthFailure.Invalid, failure.reason)
        }
    }

    @Test
    fun emailUsesSameContinuationForDifferentAddressesAndSendsNoOtherField() {
        val addresses = mutableListOf<String>()
        val api =
            transport(
                """{"next":"credentials","messageKey":"auth.continue_with_email","signInAvailable":true,"registrationAvailable":true}""",
            ) {
                assertEquals("POST", it.method)
                assertEquals("/auth/email", it.url.encodedPath)
                val body = Buffer()
                requireNotNull(it.body).writeTo(body)
                addresses.add(body.readUtf8())
            }
        assertEquals(api.email("one@example.test"), api.email("two@example.test"))
        assertEquals(listOf("""{"email":"one@example.test"}""", """{"email":"two@example.test"}"""), addresses)
    }

    @Test
    fun registrationPreflightMapsOnlyTheCapacityCodeToCapacity() {
        val full =
            transport("""{"code":"REGISTRATION_CAPACITY_REACHED"}""", 409) {
                assertEquals("GET", it.method)
                assertEquals("/auth/legal-requirements", it.url.encodedPath)
                assertEquals("en", it.header("Accept-Language"))
                assertEquals(null, it.body)
            }
        val denied = assertThrows(AuthException::class.java) { full.legalRequirements("en") }
        assertEquals(AuthFailure.Capacity, denied.reason)

        val other = transport("""{"code":"CONFLICT"}""", 409)
        assertEquals(AuthFailure.Conflict, assertThrows(AuthException::class.java) { other.legalRequirements("en") }.reason)
    }

    @Test
    fun signOutSendsCredentialsOnlyInAuthorizationHeader() {
        val calls = mutableListOf<String>()
        val api =
            transport("", 204) {
                calls.add(it.url.encodedPath)
                assertEquals("Bearer synthetic-access", it.header("Authorization"))
                assertEquals(null, it.url.query)
            }
        api.signOut("synthetic-access", false)
        api.signOut("synthetic-access", true)
        assertEquals(listOf("/auth/session/sign-out", "/auth/session/sign-out-all"), calls)
    }

    private fun transport(
        payload: String,
        status: Int = 200,
        inspect: (Request) -> Unit = {},
    ): HttpEntryAuthApi =
        HttpEntryAuthApi(
            origin,
            OkHttpClient
                .Builder()
                .addInterceptor { chain ->
                    inspect(chain.request())
                    Response
                        .Builder()
                        .request(chain.request())
                        .protocol(Protocol.HTTP_1_1)
                        .code(status)
                        .message("Synthetic")
                        .body(payload.toResponseBody("application/json".toMediaType()))
                        .build()
                }.build(),
        )
}
