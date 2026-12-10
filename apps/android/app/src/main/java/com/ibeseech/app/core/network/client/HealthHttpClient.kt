package com.ibeseech.app.core.network.client

import com.ibeseech.app.core.config.AppConfiguration
import com.ibeseech.app.core.network.api.HealthApi
import com.ibeseech.app.core.network.diagnostics.retryAfterSeconds
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.ResponseBody.Companion.toResponseBody
import retrofit2.Retrofit
import java.io.IOException
import java.util.concurrent.TimeUnit

internal class UnexpectedPayload : IOException()

internal object HealthHttpClient {
    private val approvedOrigin by lazy {
        AppConfiguration.current.apiBaseUrl
            .toString()
            .toHttpUrl()
    }
    val api: HealthApi by lazy { retrofit(approvedOrigin, builder(approvedOrigin).build()) }

    internal fun builder(origin: HttpUrl): OkHttpClient.Builder =
        OkHttpClient
            .Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .writeTimeout(10, TimeUnit.SECONDS)
            .callTimeout(35, TimeUnit.SECONDS)
            .followRedirects(false)
            .followSslRedirects(false)
            .retryOnConnectionFailure(false)
            .addInterceptor(approvedOriginOnly(origin))
            .addInterceptor(boundedResponse)
            .addNetworkInterceptor { chain ->
                val response = chain.proceed(chain.request())
                if (response.code != 503) return@addNetworkInterceptor response
                // OkHttp can follow up a 503 when Retry-After is zero. Keep only positive, bounded values.
                val delay = retryAfterSeconds(response.header("Retry-After"))
                response
                    .newBuilder()
                    .removeHeader("Retry-After")
                    .apply {
                        if (delay != null && delay > 0) header("Retry-After", delay.toString())
                    }.build()
            }

    // Preserve the API origin guard and pool. The protected media consumer
    // enforces its own body limit while streaming.
    internal fun mediaStreamBuilder(client: OkHttpClient): OkHttpClient.Builder =
        client.newBuilder().apply { interceptors().remove(boundedResponse) }

    internal fun retrofit(
        origin: HttpUrl,
        client: OkHttpClient,
    ): HealthApi =
        Retrofit
            .Builder()
            .baseUrl(origin)
            .client(client)
            .build()
            .create(HealthApi::class.java)

    private fun approvedOriginOnly(origin: HttpUrl) =
        Interceptor { chain ->
            val request = chain.request()
            val target = request.url
            if (!target.isHttps || target.host != origin.host || target.port != origin.port) {
                throw IOException("Request outside the approved HTTPS origin")
            }
            chain.proceed(request)
        }

    private val boundedResponse =
        Interceptor { chain ->
            val response = chain.proceed(chain.request())
            val body = response.body ?: return@Interceptor response
            val maxBytes = 16_384L
            body.use {
                val source = it.source()
                if (it.contentLength() > maxBytes || source.request(maxBytes + 1)) throw UnexpectedPayload()
                response.newBuilder().body(source.readByteArray().toResponseBody(it.contentType())).build()
            }
        }
}
