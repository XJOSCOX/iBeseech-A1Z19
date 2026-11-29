package com.ibeseech.app.core.network.api

import okhttp3.ResponseBody
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.Streaming

internal interface HealthApi {
    @Streaming
    @GET("health")
    suspend fun health(): Response<ResponseBody>

    @Streaming
    @GET("health/live")
    suspend fun live(): Response<ResponseBody>

    @Streaming
    @GET("health/ready")
    suspend fun ready(): Response<ResponseBody>
}
