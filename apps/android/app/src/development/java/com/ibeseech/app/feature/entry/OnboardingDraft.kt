package com.ibeseech.app.feature.entry

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.serialization.Serializable
import java.time.LocalDate
import java.util.UUID

@Serializable
internal data class OnboardingField(
    val key: String,
    val max: Int,
    val required: Boolean,
    val options: List<String> = emptyList(),
)

@Serializable
internal data class OnboardingProgress(
    val answered: Int,
    val total: Int,
    val nextField: String?,
    val discoveryEligible: Boolean,
)

@Serializable
internal data class OnboardingDraft(
    val version: Int,
    val revision: Int,
    val fields: List<OnboardingField>,
    val answers: Map<String, String?>,
    val progress: OnboardingProgress,
) {
    fun valid(): Boolean =
        version == 1 && revision >= 0 && fields.isNotEmpty() &&
            fields.map { it.key }.distinct().size == fields.size &&
            fields.all { it.key in onboardingFieldLabels && it.max in 1..1500 && it.options.all(onboardingChoiceLabels::containsKey) } &&
            answers.keys.all { key -> fields.any { it.key == key } } &&
            progress.total == fields.size && progress.answered in 0..progress.total && !progress.discoveryEligible &&
            (progress.nextField == null || fields.any { it.key == progress.nextField })

    override fun toString() = "OnboardingDraft(redacted)"
}

private fun OnboardingDraft.withSexChoices(): OnboardingDraft {
    // An existing Development release returned sex as a text field.
    val sex = fields.firstOrNull { it.key == "sex" && it.options.isEmpty() } ?: return this
    val choices = listOf("man", "woman")
    val updated = copy(fields = fields.map { if (it == sex) it.copy(options = choices) else it })
    val saved = answers[sex.key]
    if (saved.isNullOrEmpty() || saved in choices) return updated

    // Keep the stored answer in the database until the member replaces it.
    val nextField = fields.first { it.key == progress.nextField || it.key == sex.key }.key
    return updated.copy(
        answers = answers - sex.key,
        progress = progress.copy(answered = (progress.answered - 1).coerceAtLeast(0), nextField = nextField),
    )
}

@Serializable
internal data class OnboardingMutation(
    val operationId: String,
    val version: Int,
    val revision: Int,
    val field: String,
    val value: String?,
) {
    override fun toString() = "OnboardingMutation(redacted)"
}

internal class OnboardingEditor(
    private val transport: suspend (OnboardingMutation?) -> OnboardingDraft,
) {
    private data class Pending(
        val mutation: OnboardingMutation,
        val destination: Int,
    )

    var draft by mutableStateOf<OnboardingDraft?>(null)
        private set
    var position by mutableIntStateOf(0)
        private set
    var text by mutableStateOf("")
        private set
    var busy by mutableStateOf(false)
        private set
    var failure by mutableStateOf<AuthFailure?>(null)
        private set
    private var pending by mutableStateOf<Pending?>(null)

    val field: OnboardingField? get() = draft?.fields?.getOrNull(position)
    val dirty: Boolean get() = this.field?.let { text.trim() != draft?.answers?.get(it.key).orEmpty() } == true
    val retryPending: Boolean get() = pending != null
    val validText: Boolean
        get() {
            val current = this.field ?: return false
            val answer = text.trim()
            return answer.isNotEmpty() && answer.codePointCount(0, answer.length) <= current.max &&
                (current.options.isEmpty() || answer in current.options) &&
                (
                    current.key != "birthDate" || (
                        answer.matches(Regex("\\d{4}-\\d{2}-\\d{2}")) &&
                            runCatching { LocalDate.parse(answer) }.isSuccess
                    )
                ) &&
                (current.key != "preferredAgeRange" || answer.matches(Regex("\\d{2,4}\\s*-\\s*\\d{2,4}")))
        }

    fun edit(value: String) {
        if (busy || pending != null) return
        text = value
        failure = null
    }

    suspend fun choose(
        fieldKey: String,
        option: String,
    ) {
        val current = field ?: return
        if (current.key != fieldKey || option !in current.options || busy || pending != null) return
        edit(option)
        save(move = 1)
    }

    suspend fun resume() {
        if (busy) return
        if (pending != null && failure?.recoverableSessionCheck == true) {
            retry()
        } else if (draft == null && (failure == null || failure?.recoverableSessionCheck == true)) {
            retry()
        }
    }

    suspend fun retry() {
        if (busy) return
        pending?.let {
            perform(it)
            return
        }
        busy = true
        failure = null
        try {
            install(transport(null))
        } catch (error: AuthException) {
            failure = error.reason
        } finally {
            busy = false
        }
    }

    suspend fun save(
        move: Int = 0,
        skip: Boolean = false,
    ) {
        val current = field ?: return
        val snapshot = draft ?: return
        if (busy || pending != null || if (skip) current.required else !validText) return
        val answer = if (skip) null else text.trim()
        val destination = (position + move).coerceAtLeast(0)
        if (snapshot.answers.containsKey(current.key) && snapshot.answers[current.key] == answer) {
            select(destination)
            return
        }
        perform(
            Pending(
                OnboardingMutation(
                    UUID.randomUUID().toString(),
                    snapshot.version,
                    snapshot.revision,
                    current.key,
                    answer,
                ),
                destination,
            ),
        )
    }

    fun back() {
        if (!busy && pending == null) select((position - 1).coerceAtLeast(0))
    }

    private suspend fun perform(request: Pending) {
        busy = true
        failure = null
        pending = request
        try {
            val result = transport(request.mutation)
            draft = result.withSexChoices()
            pending = null
            select(request.destination)
        } catch (error: AuthException) {
            failure = error.reason
            if (error.reason == AuthFailure.Conflict) {
                pending = null
                draft = null
                try {
                    install(transport(null))
                } catch (refreshFailure: AuthException) {
                    failure = refreshFailure.reason
                }
            } else if (!error.reason.recoverableSessionCheck && error.reason != AuthFailure.RateLimited) {
                pending = null
            }
        } finally {
            busy = false
        }
    }

    private fun install(result: OnboardingDraft) {
        val restored = result.withSexChoices()
        draft = restored
        select(restored.fields.indexOfFirst { it.key == restored.progress.nextField }.takeIf { it >= 0 } ?: restored.fields.size)
    }

    private fun select(index: Int) {
        position = index.coerceIn(0, draft?.fields?.size ?: 0)
        text = field?.let { draft?.answers?.get(it.key) }.orEmpty()
    }
}
