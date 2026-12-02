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
    val educationLevels: List<String>? = null,
    val multiple: Boolean = false,
    val minSelections: Int? = null,
    val maxSelections: Int? = null,
) {
    val selectionMinimum: Int get() = minSelections ?: 1
    val selectionMaximum: Int get() = maxSelections ?: options.size

    fun valid(legacy: Boolean): Boolean =
        key in onboardingFieldLabels && max in 1..1500 &&
            options.distinct() == options && options.all { supportedOnboardingFieldChoice(key, it) } &&
            if (multiple) {
                (legacy && options.isEmpty() && minSelections == null && maxSelections == null) ||
                    (selectionMinimum in 1..selectionMaximum && selectionMaximum <= options.size)
            } else {
                minSelections == null && maxSelections == null
            }
}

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
    val configurationRevision: Int? = null,
) {
    fun valid(): Boolean =
        version == 1 && revision >= 0 && fields.isNotEmpty() && (configurationRevision == null || configurationRevision > 0) &&
            fields.map { it.key }.distinct().size == fields.size &&
            fields.all { it.valid(legacy = configurationRevision == null) } &&
            answers.keys.all { key -> fields.any { it.key == key } } &&
            progress.total == fields.size && progress.answered in 0..progress.total && !progress.discoveryEligible &&
            (progress.nextField == null || fields.any { it.key == progress.nextField })

    override fun toString() = "OnboardingDraft(redacted)"
}

private val legacyChoices =
    mapOf(
        "sex" to listOf("man", "woman"),
        "drinking" to listOf("never_drink", "drink_sometimes", "drink_regularly"),
        "smoking" to
            listOf(
                "never_smoke",
                "smoke_sometimes",
                "smoke_regularly",
                "quit_smoking",
            ),
        "children" to
            listOf(
                "have_children",
                "no_children",
            ),
        "familyPlans" to
            listOf(
                "want_children",
                "dont_want_children",
                "open_to_children",
                "undecided",
            ),
        "languages" to
            listOf(
                "lang_en",
                "lang_es",
                "lang_fr",
                "lang_ht",
                "lang_pt",
                "lang_de",
                "lang_it",
                "lang_nl",
                "lang_ar",
                "lang_zh",
                "lang_hi",
                "lang_bn",
                "lang_id",
                "lang_ja",
                "lang_ko",
                "lang_ru",
                "lang_vi",
                "lang_tr",
                "lang_ur",
                "lang_sw",
                "lang_fil",
                "other",
            ),
        "interests" to
            listOf(
                "music",
                "movies_tv",
                "reading",
                "cooking",
                "travel",
                "sports",
                "fitness",
                "outdoors",
                "gaming",
                "arts",
                "photography",
                "volunteering",
                "pets",
                "dancing",
                "other",
            ),
        "religion" to
            listOf(
                "christian",
                "muslim",
                "jewish",
                "hindu",
                "buddhist",
                "sikh",
                "jain",
                "bahai",
                "shinto",
                "taoist",
                "traditional_faith",
                "spiritual",
                "agnostic",
                "atheist",
                "no_religion",
                "other",
            ),
        "educationLevel" to
            listOf(
                "no_formal_education",
                "ged",
                "high_school",
                "vocational",
                "some_college",
                "associate",
                "bachelor",
                "master",
                "doctorate",
                "other",
            ),
    )

private val discoveryProfileQuestionKeys =
    setOf("cannabis", "pets", "fitness", "diet", "zodiac", "loveLanguage", "communicationStyle", "personalityType", "occupationCategory")
private val discoveryProfileChoiceId = Regex("[a-z][a-z0-9_]{0,63}")

internal val onboardingChoiceFieldKeys =
    legacyChoices.keys + setOf("datingPreference", "relationshipIntentions", "relationshipStructure") + discoveryProfileQuestionKeys

internal fun onboardingLanguageCode(choice: String): String? =
    choice.removePrefix("lang_").takeIf { choice.startsWith("lang_") && choice in legacyChoices.getValue("languages") }

internal fun supportedOnboardingChoice(choice: String): Boolean = choice in onboardingChoiceLabels || onboardingLanguageCode(choice) != null

internal fun supportedOnboardingFieldChoice(
    key: String,
    choice: String,
): Boolean = supportedOnboardingChoice(choice) || (key in discoveryProfileQuestionKeys && discoveryProfileChoiceId.matches(choice))

private fun OnboardingField.acceptsChoice(answer: String): Boolean {
    if (options.isEmpty()) return true
    if (!multiple) return answer in options
    val selections = answer.split(',')
    return selections.size in selectionMinimum..selectionMaximum &&
        selections.distinct().size == selections.size && selections.all { it in options }
}

private val degreeChoices = listOf("associate", "bachelor", "master", "doctorate")
private val onboardingPromptFields = setOf("prompt1", "prompt2", "prompt3", "prompt4", "prompt5")
private val deferredOnboardingFields = onboardingPromptFields + setOf("preferredAgeRange", "preferredDistance")

internal fun isOnboardingPromptField(key: String): Boolean = key in onboardingPromptFields

internal fun isOnboardingBiographyField(key: String?): Boolean = key == "biography" || key in onboardingPromptFields

private fun OnboardingDraft.withChoicePolicy(): OnboardingDraft {
    // A revision-aware response contains the complete effective question and choice policy.
    if (configurationRevision != null) return this
    val definitions =
        fields.filterNot { it.key in deferredOnboardingFields }.map { field ->
            val choices = legacyChoices[field.key]
            if (field.options.isEmpty() && choices != null) {
                val multiple = field.key == "languages" || field.key == "interests"
                field.copy(options = choices, multiple = multiple)
            } else {
                field
            }
        }
    val obsolete =
        definitions
            .filter { field ->
                val answer = answers[field.key]
                answer != null && (!field.acceptsChoice(answer) || (field.key == "height" && heightCentimeters(answer) == null))
            }.map(OnboardingField::key)
            .toSet()
    var visible = answers - obsolete - deferredOnboardingFields
    val school = definitions.firstOrNull { it.key == "school" }
    val schoolSkipped =
        school != null && "educationLevel" in visible && visible["educationLevel"] !in (school.educationLevels ?: degreeChoices)
    if (schoolSkipped) visible = visible + ("school" to null)
    val nextField =
        definitions
            .firstOrNull { field ->
                field.key in obsolete || (field.key == progress.nextField && !(field.key == "school" && schoolSkipped))
            }?.key ?: definitions.firstOrNull { it.key !in visible }?.key
    return copy(
        fields = definitions,
        answers = visible,
        progress =
            progress.copy(
                answered = visible.size,
                total = definitions.size,
                nextField = nextField,
            ),
    )
}

@Serializable
internal data class OnboardingMutation(
    val operationId: String,
    val version: Int,
    val revision: Int,
    val field: String,
    val value: String?,
    val configurationRevision: Int? = null,
) {
    override fun toString() = "OnboardingMutation(redacted)"
}

internal class OnboardingEditor(
    private val transport: suspend (OnboardingMutation?) -> OnboardingDraft,
) {
    private data class Pending(
        val mutation: OnboardingMutation,
        val source: Int,
        val destination: Int,
        val advanceEarly: Boolean,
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
    private val unsentEdits = mutableMapOf<String, String>()
    private var entrySection: OnboardingSection? = null

    val field: OnboardingField? get() = draft?.fields?.getOrNull(position)
    val dirty: Boolean get() = this.field?.let { text.trim() != draft?.answers?.get(it.key).orEmpty() } == true
    val retryPending: Boolean get() = pending != null
    val canEditText: Boolean
        get() = pending?.let { busy && it.advanceEarly && position != it.source } ?: !busy
    val validText: Boolean
        get() {
            val current = this.field ?: return false
            val answer = text.trim()
            return answer.isNotEmpty() && answer.codePointCount(0, answer.length) <= current.max &&
                current.acceptsChoice(answer) &&
                (current.key != "height" || heightCentimeters(answer) != null) &&
                (
                    current.key != "birthDate" || (
                        answer.matches(Regex("\\d{4}-\\d{2}-\\d{2}")) &&
                            runCatching { LocalDate.parse(answer) }.isSuccess
                    )
                ) &&
                (current.key != "preferredAgeRange" || answer.matches(Regex("\\d{2,4}\\s*-\\s*\\d{2,4}")))
        }

    fun edit(value: String) {
        if (!canEditText) return
        text = value
        if (pending == null) failure = null
    }

    suspend fun choose(
        fieldKey: String,
        option: String,
        advance: Boolean = true,
    ) {
        val current = field ?: return
        if (current.key != fieldKey || current.multiple || option !in current.options || busy || pending != null) return
        edit(option)
        save(advance = advance)
    }

    suspend fun updateSavedChoice(
        fieldKey: String,
        option: String,
    ) {
        if (busy) return
        pending?.let { request ->
            if (request.mutation.field != fieldKey) return
            perform(request)
            if (failure != null) return
        }
        val snapshot = draft ?: return
        val target = snapshot.fields.firstOrNull { it.key == fieldKey } ?: return
        if (target.multiple || option !in target.options || snapshot.answers[fieldKey] == option) return
        rememberUnsentEdit()
        perform(
            Pending(
                OnboardingMutation(
                    UUID.randomUUID().toString(),
                    snapshot.version,
                    snapshot.revision,
                    fieldKey,
                    option,
                    snapshot.configurationRevision,
                ),
                position,
                position,
                advanceEarly = false,
            ),
        )
    }

    suspend fun resume() {
        if (busy) return
        if (pending != null && failure?.recoverableSessionCheck == true) {
            retry()
        } else if (draft == null && (failure == null || failure?.recoverableSessionCheck == true)) {
            retry()
        } else if (pending == null && draft?.configurationRevision != null && failure == null) {
            val currentKey = field?.key
            rememberUnsentEdit()
            busy = true
            try {
                install(transport(null), currentKey, atEnd = currentKey == null)
            } catch (_: AuthException) {
                // Keep the last verified draft when refresh is unavailable.
            } finally {
                busy = false
            }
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
        skip: Boolean = false,
        advance: Boolean = true,
    ) {
        val current = field ?: return
        val snapshot = draft ?: return
        if (busy || pending != null || if (skip) current.required else !validText) return
        val answer = if (skip) null else text.trim()
        val destination = if (advance) position + 1 else position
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
                    snapshot.configurationRevision,
                ),
                position,
                destination,
                advanceEarly =
                    advance && current.key != "birthDate" && current.key != "educationLevel" &&
                        questionIndex(snapshot, destination, direction = 1) in snapshot.fields.indices,
            ),
        )
    }

    fun startAt(section: OnboardingSection) {
        if (busy || pending != null) return
        val snapshot = draft
        if (snapshot == null) {
            entrySection = section
        } else {
            rememberUnsentEdit()
            select(sectionStart(snapshot, section))
        }
    }

    fun openField(
        key: String,
        reviewedDraft: OnboardingDraft? = null,
    ) {
        if (busy || pending != null) return
        val source = reviewedDraft?.withChoicePolicy() ?: draft ?: return
        val index = source.fields.indexOfFirst { it.key == key }
        if (index < 0) return
        rememberUnsentEdit()
        draft = source
        failure = null
        select(index)
    }

    fun back() {
        if (!busy && pending == null) {
            rememberUnsentEdit()
            select((position - 1).coerceAtLeast(0), direction = -1)
        }
    }

    fun backToAbout() {
        val lastAbout = draft?.fields?.indexOfLast { !isOnboardingBiographyField(it.key) } ?: return
        if (!busy && pending == null && lastAbout >= 0) {
            rememberUnsentEdit()
            select(lastAbout, direction = -1)
        }
    }

    private suspend fun perform(request: Pending) {
        busy = true
        failure = null
        pending = request
        if (request.advanceEarly) select(request.destination)
        try {
            val result = transport(request.mutation)
            val displayedField = field?.key
            draft = result.withChoicePolicy()
            unsentEdits.remove(request.mutation.field)
            pending = null
            if (!request.advanceEarly || field?.key != displayedField) select(request.destination)
        } catch (error: AuthException) {
            if (request.advanceEarly) {
                rememberUnsentEdit()
                select(request.source)
                text = request.mutation.value.orEmpty()
            }
            failure = error.reason
            if (error.reason == AuthFailure.Conflict) {
                pending = null
                request.mutation.value?.let { unsentEdits[request.mutation.field] = it }
                try {
                    install(transport(null), request.mutation.field)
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

    private fun install(
        result: OnboardingDraft,
        currentKey: String? = null,
        atEnd: Boolean = false,
    ) {
        val restored = result.withChoicePolicy()
        draft = restored
        val entry = entrySection
        entrySection = null
        val next = restored.fields.indexOfFirst { it.key == restored.progress.nextField }.takeIf { it >= 0 }
        val current = currentKey?.let { key -> restored.fields.indexOfFirst { it.key == key }.takeIf { it >= 0 } }
        select(entry?.let { sectionStart(restored, it) } ?: current ?: next?.takeUnless { atEnd } ?: restored.fields.size)
    }

    private fun sectionStart(
        snapshot: OnboardingDraft,
        section: OnboardingSection,
    ): Int =
        when (section) {
            OnboardingSection.About -> {
                0
            }

            OnboardingSection.Preferences, OnboardingSection.Biography -> {
                snapshot.fields.indexOfFirst { isOnboardingBiographyField(it.key) }.takeIf { it >= 0 } ?: snapshot.fields.size
            }

            else -> {
                snapshot.fields.size
            }
        }

    private fun select(
        index: Int,
        direction: Int = 1,
    ) {
        val snapshot = draft ?: return
        position = questionIndex(snapshot, index, direction)
        text = field?.let { unsentEdits.remove(it.key) ?: snapshot.answers[it.key] }.orEmpty()
    }

    private fun rememberUnsentEdit() {
        field?.let { if (dirty) unsentEdits[it.key] = text }
    }

    private fun questionIndex(
        snapshot: OnboardingDraft,
        index: Int,
        direction: Int,
    ): Int {
        val target = snapshot.fields.getOrNull(index)
        val education = snapshot.answers["educationLevel"]
        val skipSchool =
            target?.key == "school" && "educationLevel" in snapshot.answers &&
                education !in (target.educationLevels ?: degreeChoices)
        val nextIndex = if (skipSchool) index + (if (direction < 0) -1 else 1) else index
        return nextIndex.coerceIn(0, snapshot.fields.size)
    }
}
