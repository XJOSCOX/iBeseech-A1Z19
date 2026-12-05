package com.ibeseech.app.feature.entry.realtime

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.time.Instant

internal const val REALTIME_PROTOCOL = "ibeseech.rt.v1"
internal const val REALTIME_FRAME_BYTES = 16_384

internal enum class RealtimeScope(
    val wire: String,
) {
    Account("account"),
    Sync("sync"),
}

internal data class RealtimeStream(
    val stream: String,
    val epoch: String,
)

internal sealed interface RealtimeMessage {
    data object Welcome : RealtimeMessage

    data class Subscribed(
        val scope: RealtimeScope,
        val address: RealtimeStream,
    ) : RealtimeMessage

    data class Acknowledged(
        val address: RealtimeStream,
        val revision: Long,
        val cursor: String,
    ) : RealtimeMessage

    data class Resync(
        val address: RealtimeStream,
        val revision: Long?,
    ) : RealtimeMessage

    data class Durable(
        val address: RealtimeStream,
        val id: String,
        val revision: Long,
    ) : RealtimeMessage

    data class Temporary(
        val address: RealtimeStream,
        val id: String,
        val expires: Instant,
    ) : RealtimeMessage

    data class Retry(
        val afterSeconds: Int,
    ) : RealtimeMessage

    data object Unsupported : RealtimeMessage
}

internal object RealtimeWire {
    private val uuid = Regex("[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}")
    private val revision = Regex("0|[1-9][0-9]{0,18}")

    fun parse(text: String): RealtimeMessage =
        try {
            require(text.length <= REALTIME_FRAME_BYTES && text.toByteArray().size <= REALTIME_FRAME_BYTES && shallow(text))
            val root = Json.parseToJsonElement(text) as JsonObject
            require(root["v"] == JsonPrimitive(1))
            val key = root.string("kind") to root.string("type")
            when (key) {
                "control" to "welcome" -> {
                    root.timestamp("at")
                    RealtimeMessage.Welcome
                }

                "control" to "subscribed" -> {
                    RealtimeMessage.Subscribed(
                        RealtimeScope.entries.single { it.wire == root.string("scope") },
                        root.stream(),
                    )
                }

                "control" to "ack" -> {
                    RealtimeMessage.Acknowledged(root.stream(), root.revision(), root.opaque("cursor"))
                }

                "control" to "resync.required" -> {
                    RealtimeMessage.Resync(root.stream(), if ("revision" in root) root.revision() else null)
                }

                "event" to "account.changed" -> {
                    root.emptyEvent()
                    RealtimeMessage.Durable(root.stream(), root.opaque("id"), root.revision().also { require(it > 0) })
                }

                "event" to "scope.temporary" -> {
                    root.emptyEvent()
                    RealtimeMessage.Temporary(root.stream(), root.opaque("id"), root.timestamp("expiresAt"))
                }

                "control" to "retry" -> {
                    val value = root["afterSeconds"] as JsonPrimitive
                    val seconds = value.content.toInt()
                    require(!value.isString && seconds in 1..120)
                    RealtimeMessage.Retry(seconds)
                }

                else -> {
                    RealtimeMessage.Unsupported
                }
            }
        } catch (_: RuntimeException) {
            RealtimeMessage.Unsupported
        }

    // The accepted wire envelope only nests an empty payload. Limit nesting
    // before handing text to the JSON decoder, even inside a small frame.
    private fun shallow(text: String): Boolean {
        var braces = 0
        var quoted = false
        var escaped = false
        for (character in text) {
            when {
                escaped -> escaped = false
                quoted && character == '\\' -> escaped = true
                character == '"' -> quoted = !quoted
                !quoted && (character == '{' || character == '[') -> if (++braces > 4) return false
                !quoted && (character == '}' || character == ']') -> braces--
            }
        }
        return !quoted && braces == 0
    }

    fun subscribe(
        scope: RealtimeScope,
        cursor: String?,
    ) = command("subscribe") {
        put("scope", scope.wire)
        cursor?.let { put("cursor", it) }
    }

    fun unsubscribe(address: RealtimeStream) = command("unsubscribe") { put("stream", address.stream) }

    fun checkpoint(
        type: String,
        address: RealtimeStream,
        revision: Long,
    ) = command(type) {
        put("stream", address.stream)
        put("epoch", address.epoch)
        put("revision", revision.toString())
    }

    private fun command(
        type: String,
        fields: kotlinx.serialization.json.JsonObjectBuilder.() -> Unit,
    ) = buildJsonObject {
        put("v", 1)
        put("kind", "control")
        put("type", type)
        fields()
    }.toString()

    private fun JsonObject.string(key: String): String = (get(key) as JsonPrimitive).also { require(it.isString) }.content

    private fun JsonObject.opaque(key: String) = string(key).also { require(uuid.matches(it)) }

    private fun JsonObject.stream() = RealtimeStream(opaque("stream"), opaque("epoch"))

    private fun JsonObject.revision() = string("revision").also { require(revision.matches(it)) }.toLong()

    private fun JsonObject.timestamp(key: String): Instant = Instant.parse(string(key))

    private fun JsonObject.emptyEvent() {
        require(get("payload") == JsonObject(emptyMap()))
        timestamp("at")
    }
}
