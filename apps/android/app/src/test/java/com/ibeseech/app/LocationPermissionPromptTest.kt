package com.ibeseech.app

import com.ibeseech.app.feature.entry.LocationPermissionAction
import com.ibeseech.app.feature.entry.LocationPermissionHistory
import com.ibeseech.app.feature.entry.locationPermissionAction
import org.junit.Assert.assertEquals
import org.junit.Test

class LocationPermissionPromptTest {
    @Test
    fun aNewInstallationAllowsAnExplicitPermissionRequest() {
        assertEquals(LocationPermissionAction.Request, locationPermissionAction(LocationPermissionHistory.NeverRequested, false, false))
    }

    @Test
    fun recoveryDistinguishesDenialRationaleSettingsAndExpiredGrant() {
        assertEquals(LocationPermissionAction.Explain, locationPermissionAction(LocationPermissionHistory.Denied, true, false))
        assertEquals(LocationPermissionAction.Settings, locationPermissionAction(LocationPermissionHistory.Denied, false, false))
        assertEquals(LocationPermissionAction.Request, locationPermissionAction(LocationPermissionHistory.Granted, false, false))
        assertEquals(LocationPermissionAction.Settings, locationPermissionAction(LocationPermissionHistory.Granted, false, true))
        assertEquals(LocationPermissionAction.Request, locationPermissionAction(LocationPermissionHistory.Requested, false, false))
    }
}
