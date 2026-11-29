package com.ibeseech.app.feature.entry

import android.text.Annotation
import android.text.Spanned
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextDecoration
import com.ibeseech.app.R
import com.ibeseech.app.feature.entry.legal.PolicyId

@Composable
internal fun LoginPolicyNotice(onPolicy: (PolicyId) -> Unit) {
    val copy = LocalResources.current.getText(R.string.entry_login_policy_notice)
    val colors = MaterialTheme.colorScheme
    val linkStyle = SpanStyle(color = colors.primary, textDecoration = TextDecoration.Underline)
    val text =
        buildAnnotatedString {
            append(copy.toString())
            if (copy is Spanned) {
                copy.getSpans(0, copy.length, Annotation::class.java).forEach { span ->
                    val policy = PolicyId.entries.firstOrNull { span.key == "policy" && it.identifier == span.value }
                    if (policy != null) {
                        addLink(
                            LinkAnnotation.Clickable(
                                tag = policy.identifier,
                                styles =
                                    TextLinkStyles(
                                        style = SpanStyle(color = colors.primary, textDecoration = TextDecoration.Underline),
                                    ),
                                linkInteractionListener = { onPolicy(policy) },
                            ),
                            start = copy.getSpanStart(span),
                            end = copy.getSpanEnd(span),
                        )
                    }
                }
            }
        }

    Text(
        text,
        modifier = Modifier.testTag("login-policy-notice"),
        color = colors.onSurfaceVariant,
        style = MaterialTheme.typography.bodyMedium,
    )
}
