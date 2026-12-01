import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  readStaffRegistration,
  staffAuthorizationCodeDigest,
} from '@ibeseech/configuration/server';
import { StaffGateway, staffToken } from '@ibeseech/database/staff';

export async function verifyStaffFoundation({
  databaseUrl,
  custody,
  sql,
  totp,
}) {
  const codes = {
    FOUNDER_1: staffToken(),
    FOUNDER_2: staffToken(),
    ADMINISTRATOR_1: staffToken(),
    MODERATOR_1: staffToken(),
    REVIEWER_12: staffToken(),
    REVIEWER_13: staffToken(),
    REVIEWER_14: staffToken(),
  };
  const options = {
    databaseUrl,
    key: custody,
    tokenSeconds: 300,
    idleSeconds: 900,
    lifetimeSeconds: 28800,
  };
  const service = (STAFF_REGISTRATION_MODE) =>
    new StaffGateway({
      ...options,
      staffRegistration: readStaffRegistration({
        ...codes,
        STAFF_REGISTRATION_MODE,
      }),
    });
  const invite = service('invite_only');
  const closed = service('closed');
  const open = service('open');
  const browser = staffToken();
  const password = 'Synthetic-fixture-password-123';
  const email = (name) => `${name}@staff-fixture.invalid`;
  const begin = (name, code, browserKey = browser) =>
    invite.enroll(email(name), password, code, browserKey);
  async function finish(name, code) {
    const started = await begin(name, code);
    assert.equal(started.ok, true);
    assert.equal((await invite.redeem(started.token, browser)).ok, false);
    const proved = await invite.verify(
      started.token,
      browser,
      totp(started.setupKey),
    );
    assert.equal(proved.ok, true);
    assert.equal(proved.codes.length, 8);
    assert.equal((await invite.redeem(proved.gateway, browser)).ok, false);
    assert.equal(
      (
        await invite.completeProfile(
          proved.gateway,
          browser,
          'Before acknowledgement',
          email(name),
        )
      ).ok,
      false,
    );
    assert.equal(
      (await invite.redeem(proved.gateway, browser, true)).profileRequired,
      true,
    );
    assert.equal(
      (
        await invite.completeProfile(
          proved.gateway,
          staffToken(),
          'Wrong browser',
          email(name),
        )
      ).ok,
      false,
    );
    assert.equal(
      (
        await invite.completeProfile(
          proved.gateway,
          browser,
          'Wrong identity',
          email('wrong'),
        )
      ).ok,
      false,
    );
    const session = await invite.completeProfile(
      proved.gateway,
      browser,
      `Fixture ${name}`,
      email(name),
    );
    assert.equal(session.ok, true);
    return { session: session.session, codes: proved.codes };
  }
  try {
    assert.equal((await begin('invalid', staffToken())).ok, false);
    assert.equal(
      (await begin('unissued-admin', codes.ADMINISTRATOR_1)).ok,
      false,
    );
    const founder = await finish('founder', codes.FOUNDER_1);
    assert.equal((await begin('second-founder', codes.FOUNDER_2)).ok, false);
    const administrator = await finish('administrator', codes.ADMINISTRATOR_1);
    const moderator = await finish('moderator', codes.MODERATOR_1);
    const providerId = randomUUID();
    const memberId = sql(`
      CREATE SCHEMA member_provider_fixture;
      CREATE TABLE member_provider_fixture.users(id uuid PRIMARY KEY,email text UNIQUE NOT NULL);
      INSERT INTO member_provider_fixture.users(id,email) VALUES('${providerId}','${email('reviewer')}');
      WITH member AS (INSERT INTO ibeseech.accounts DEFAULT VALUES RETURNING id)
      INSERT INTO ibeseech.provider_identities(account_id,issuer,subject,verified_at,verified_method)
        SELECT id,'https://member-fixture.invalid','${providerId}',now(),'PASSWORD' FROM member
        RETURNING account_id;
    `);
    const reviewer = await finish('reviewer', codes.REVIEWER_12);
    assert.notEqual((await invite.session(reviewer.session)).staff, memberId);
    assert.equal((await invite.session(memberId)).ok, false);
    assert.equal(
      (await invite.invite(founder.session, email('reviewer'), 'reviewer')).ok,
      false,
    );
    assert.equal(
      sql('SELECT count(*) FROM ibeseech.authorization_conflicts'),
      '0',
    );
    for (const [role, staff] of Object.entries({
      founder,
      administrator,
      moderator,
      reviewer,
    })) {
      assert.equal((await invite.session(staff.session)).role, role);
    }
    assert.equal((await begin('reuse', codes.REVIEWER_12)).ok, false);
    const race = await Promise.all([
      begin('race-first', codes.REVIEWER_13, staffToken()),
      begin('race-second', codes.REVIEWER_13, staffToken()),
    ]);
    assert.equal(race.filter(({ ok }) => ok).length, 1);
    const revoked = staffAuthorizationCodeDigest(codes.REVIEWER_14);
    assert.equal(
      sql(
        `SET ROLE ibeseech_migrator; SELECT ibeseech.revoke_staff_registration_code('local','${revoked}');`,
      ),
      't',
    );
    assert.equal((await begin('revoked', codes.REVIEWER_14)).ok, false);
    assert.equal(
      (await closed.enroll(email('closed'), password, staffToken(), browser))
        .ok,
      false,
    );
    assert.equal(
      (await closed.password(email('founder'), password, browser)).ok,
      true,
    );
    assert.equal(
      (await invite.applyForStaff('Fixture applicant', email('applicant'))).ok,
      false,
    );
    assert.equal(
      (await open.applyForStaff('Fixture applicant', email('applicant'))).ok,
      true,
    );
    assert.equal(
      (await open.applyForStaff('Fixture applicant', email('applicant'))).ok,
      true,
    );
    assert.equal(
      (await open.password(email('applicant'), password, browser)).ok,
      false,
    );
    const applications = await invite.admin(
      founder.session,
      'staff.applications',
    );
    assert.equal(applications.rows.length, 1);
    assert.equal(applications.rows[0].email, email('applicant'));
    assert.equal(
      (await invite.admin(reviewer.session, 'staff.applications')).ok,
      false,
    );
    assert.equal(
      (
        await invite.invite(
          reviewer.session,
          email('escalate'),
          'administrator',
        )
      ).ok,
      false,
    );
    assert.equal((await invite.admin(staffToken(), 'navigation')).ok, false);
    const founderAreas = (await invite.admin(founder.session, 'navigation'))
      .areas;
    const reviewerAreas = (await invite.admin(reviewer.session, 'navigation'))
      .areas;
    assert.ok(
      founderAreas.includes('members') && founderAreas.includes('invitations'),
    );
    assert.ok(
      reviewerAreas.includes('account') &&
        !reviewerAreas.includes('members') &&
        !reviewerAreas.includes('invitations'),
    );
    assert.deepEqual(
      (await invite.admin(founder.session, 'account.profile')).contact,
      { name: 'Fixture founder', email: email('founder') },
    );
    assert.equal(
      (
        await invite.admin(founder.session, 'account.profile.save', {
          name: 'Updated name',
          email: email('different'),
        })
      ).ok,
      false,
    );
    assert.equal(
      (
        await invite.admin(founder.session, 'account.profile.save', {
          name: 'Updated name',
          email: email('founder'),
        })
      ).ok,
      true,
    );
    const founderSessions = await invite.admin(
      founder.session,
      'account.sessions',
    );
    assert.equal(
      (
        await invite.admin(reviewer.session, 'account.session.revoke', {
          context: founderSessions.sessions[0].id,
        })
      ).ok,
      false,
    );
    const capacity = (operation, input, by = founder.session) =>
      open.admin(by, operation, input);
    const subordinateLimits = {
      total: 100,
      administrator: 5,
      moderator: 20,
      reviewer: 3,
    };
    assert.equal(
      (
        await capacity(
          'capacity.save',
          { mode: 'open', limits: subordinateLimits },
          administrator.session,
        )
      ).ok,
      false,
    );
    assert.equal(
      (
        await capacity('capacity.save', {
          mode: 'open',
          limits: { ...subordinateLimits, reviewer: 31 },
        })
      ).ok,
      false,
    );
    assert.equal(
      (
        await invite.admin(founder.session, 'capacity.save', {
          mode: 'open',
          limits: subordinateLimits,
        })
      ).ok,
      false,
    );
    assert.equal(
      (
        await capacity('capacity.save', {
          mode: 'open',
          limits: subordinateLimits,
        })
      ).ok,
      true,
    );
    const approved = await Promise.all(
      ['capacity-first', 'capacity-second'].map((name) =>
        open.invite(founder.session, email(name), 'reviewer', undefined, 2),
      ),
    );
    assert.ok(approved.every(({ ok }) => ok));
    assert.equal(
      sql(
        "SELECT count(*) FROM ibeseech.staff_invitations WHERE used_at IS NULL AND expires_at BETWEEN now()+interval '110 minutes' AND now()+interval '125 minutes'",
      ),
      '2',
    );
    const attempts = await Promise.all(
      approved.map(({ invitation }, index) =>
        [invite, open][index].enroll(
          email(['capacity-first', 'capacity-second'][index]),
          password,
          invitation,
          staffToken(),
        ),
      ),
    );
    assert.equal(attempts.filter(({ ok }) => ok).length, 1);
    assert.equal(
      (
        await capacity('capacity.save', {
          mode: 'open',
          limits: { ...subordinateLimits, total: 6 },
        })
      ).ok,
      true,
    );
    const beyondTotal = await open.invite(
      founder.session,
      email('beyond-total'),
      'moderator',
    );
    assert.equal(
      (
        await open.enroll(
          email('beyond-total'),
          password,
          beyondTotal.invitation,
          browser,
        )
      ).ok,
      false,
    );
    const reviewerId = (await invite.session(reviewer.session)).staff;
    const moderatorId = (await invite.session(moderator.session)).staff;
    assert.equal(
      (
        await open.admin(founder.session, 'staff.role', {
          id: moderatorId,
          role: 'reviewer',
        })
      ).ok,
      false,
    );
    assert.equal((await open.session(moderator.session)).ok, true);
    assert.equal(
      (
        await open.admin(founder.session, 'staff.role', {
          id: moderatorId,
          role: 'administrator',
        })
      ).ok,
      true,
    );
    assert.equal((await open.session(moderator.session)).ok, false);
    assert.equal(
      (await open.admin(founder.session, 'staff.disable', { id: reviewerId }))
        .ok,
      true,
    );
    const lowered = await capacity('capacity.save', {
      mode: 'closed',
      limits: { ...subordinateLimits, total: 4, reviewer: 1 },
    });
    assert.equal(lowered.ok, true);
    assert.equal(lowered.occupancy.reviewer, 3);
    assert.equal(lowered.occupancy.total, 6);
    assert.equal(await invite.registrationMode(), 'closed');
    assert.equal(
      (await open.admin(founder.session, 'staff.enable', { id: reviewerId }))
        .ok,
      false,
    );
    assert.equal(
      (
        await capacity('capacity.save', {
          mode: 'open',
          limits: subordinateLimits,
        })
      ).ok,
      true,
    );
    assert.equal(
      (await open.admin(founder.session, 'staff.enable', { id: reviewerId }))
        .ok,
      true,
    );
    assert.equal(await invite.registrationMode(), 'invite_only');
    const login = await invite.password(email('reviewer'), password, browser);
    const recovery = await invite.recover(
      login.token,
      browser,
      reviewer.codes[0],
    );
    assert.equal(recovery.ok, true);
    assert.equal(
      (await invite.recover(login.token, browser, reviewer.codes[0])).ok,
      false,
    );
    const newFactor = await invite.verify(
      recovery.token,
      browser,
      totp(recovery.setupKey),
    );
    assert.equal((await invite.redeem(newFactor.gateway, browser)).ok, true);
    assert.equal((await invite.session(reviewer.session)).ok, false);
    const newPassword = 'Synthetic-passphrase-replacement-456';
    assert.equal(
      (
        await invite.admin(founder.session, 'account.password.change', {
          current: password,
          next: newPassword,
        })
      ).ok,
      true,
    );
    assert.equal((await invite.session(founder.session)).ok, false);
    assert.equal(
      (await invite.password(email('founder'), password, browser)).ok,
      false,
    );
    assert.equal(
      (await invite.password(email('founder'), newPassword, browser)).ok,
      true,
    );
    assert.equal(
      sql(
        "SELECT count(*) FROM ibeseech.authorization_audit WHERE environment='local' AND operation='staff.registration.code'",
      ),
      '5',
    );
    assert.equal(
      sql(
        "SELECT count(*) FROM ibeseech.authorization_audit WHERE environment='local' AND operation='staff.password.change'",
      ),
      '1',
    );
  } finally {
    await Promise.all([invite.close(), closed.close(), open.close()]);
  }
}
