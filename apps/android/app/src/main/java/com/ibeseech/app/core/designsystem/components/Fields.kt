package com.ibeseech.app.core.designsystem.components

import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import com.ibeseech.app.R
import com.ibeseech.app.core.designsystem.theme.LocalFeedbackColors
import com.ibeseech.app.core.designsystem.tokens.DesignTokens

@Composable
internal fun FoundationTextField(
    value: String,
    onChange: (String) -> Unit,
    label: String,
    enabled: Boolean = true,
    error: String? = null,
    shape: Shape = MaterialTheme.shapes.medium,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    autofill: ContentType? = null,
    multiline: Boolean = false,
    modifier: Modifier = Modifier,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
    visualTransformation: VisualTransformation = VisualTransformation.None,
) {
    FoundationField(
        value,
        onChange,
        label,
        enabled,
        error,
        shape,
        transformation = visualTransformation,
        keyboardOptions = keyboardOptions,
        keyboardActions = keyboardActions,
        autofill = autofill,
        multiline = multiline,
        modifier = modifier,
    )
}

@Composable
internal fun FoundationPasswordField(
    value: String,
    onChange: (String) -> Unit,
    label: String,
    enabled: Boolean = true,
    error: String? = null,
    shape: Shape = MaterialTheme.shapes.medium,
    autofill: ContentType = ContentType.Password,
    successDescription: String? = null,
    onDone: (() -> Unit)? = null,
) {
    var visible by remember { mutableStateOf(false) }
    FoundationField(
        value,
        onChange,
        label,
        enabled,
        error,
        shape,
        transformation = if (visible) VisualTransformation.None else PasswordVisualTransformation(),
        keyboardOptions =
            KeyboardOptions(
                keyboardType = KeyboardType.Password,
                imeAction = if (onDone == null) ImeAction.Default else ImeAction.Done,
            ),
        keyboardActions = if (onDone == null) KeyboardActions.Default else KeyboardActions(onDone = { onDone() }),
        autofill = autofill,
        action = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (successDescription != null) {
                    Text(
                        "✓",
                        modifier = Modifier.clearAndSetSemantics { contentDescription = successDescription },
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.primary,
                    )
                }
                FoundationIconButton(
                    icon = painterResource(if (visible) R.drawable.foundation_visibility_off else R.drawable.foundation_visibility),
                    description = stringResource(if (visible) R.string.foundation_hide_password else R.string.foundation_show_password),
                    onClick = { visible = !visible },
                    enabled = enabled,
                )
            }
        },
    )
}

@Composable
private fun FoundationField(
    value: String,
    onChange: (String) -> Unit,
    label: String,
    enabled: Boolean,
    error: String?,
    shape: Shape,
    transformation: VisualTransformation = VisualTransformation.None,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
    autofill: ContentType? = null,
    multiline: Boolean = false,
    action: (@Composable () -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    val disabled = LocalFeedbackColors.current.disabledText
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(label) },
        enabled = enabled,
        isError = error != null,
        supportingText = error?.let { message -> { Text(message) } },
        trailingIcon = action,
        keyboardOptions = keyboardOptions,
        keyboardActions = keyboardActions,
        visualTransformation = transformation,
        singleLine = !multiline,
        minLines = if (multiline) 4 else 1,
        shape = shape,
        modifier =
            modifier.fillMaxWidth().sizeIn(minHeight = DesignTokens.touchTarget).semantics {
                if (autofill != null) contentType = autofill
            },
        colors =
            OutlinedTextFieldDefaults.colors(
                disabledTextColor = disabled,
                disabledLabelColor = disabled,
                disabledBorderColor = MaterialTheme.colorScheme.outline,
            ),
    )
}
