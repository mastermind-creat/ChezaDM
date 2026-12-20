import express from 'express';
import {
  getClientIp,
  getRequestId,
  recordAuditLog,
  requireAdminSession,
  requirePermission,
  requireRecentPasswordAuth,
  type AdminAuthenticatedRequest,
} from './admin.ts';
import {
  BUSINESS_CATEGORIES,
  createBusinessVerificationApplication,
  fulfillBusinessVerificationPayment,
  getActiveVerifiedBusinessBadge,
  getUserBusinessVerifications,
  initializeBusinessVerificationCheckout,
  listAdminBusinessVerifications,
  reviewAdminBusinessVerification,
  runVerificationExpiryCron,
  sendBusinessPhoneOtp,
  verifyBusinessPhoneOtp,
} from './business-verification.ts';
import {
  activateChamaOnRoom,
  addChamaMember,
  addChamaMemberByUsername,
  approveTurnSwap,
  calculateMemberExitShare,
  canPayChamaPlus,
  castChamaVote,
  closeChama,
  closeChamaVote,
  confirmContribution,
  confirmPayoutReceipt,
  createChamaApprovalRequest,
  createChamaMeeting,
  createChamaRoom,
  createChamaVote,
  decideChamaApprovalRequest,
  decideChamaJoinRequest,
  escalateChamaDispute,
  exportChamaStatementCsv,
  exportChamaStatementHtml,
  fulfillChamaPlusPayment,
  getAdminChamasOverview,
  getChamaDetails,
  getChamaStatusForRoom,
  initializeChamaPlusCheckout,
  initializeChamaPlusMpesaStk,
  inspectChamaLedgerForDispute,
  purchaseChamaPlusWithWallet,
  listChamaApprovalRequests,
  listChamaDisputes,
  listChamaJoinRequests,
  listChamaLedgerEntries,
  listChamaMeetings,
  listChamaReconciliations,
  listChamaTurnSwaps,
  listChamaVotes,
  listContributionClaims,
  listPayoutConfirmations,
  listUserChamas,
  postChamaMinutes,
  raiseChamaDispute,
  registerChamaHooks,
  requestJoinChamaByInvite,
  requestTurnSwap,
  respondToChamaDispute,
  respondTurnSwap,
  reviewContributionClaim,
  runChamaRemindersCron,
  setChamaSuspensionStatus,
  submitChamaReconciliation,
  submitContributionClaim,
  updateChamaConstitutionAndMeta,
  verifyChamaChainIntegrity,
  type ChamaFrequency,
  type ChamaMode,
} from './chamas.ts';
import {
  KENYAN_COUNTIES,
  listAdminScamAlertsAndAppeals,
  listAdminScamReports,
  listPublicScamAlerts,
  lookupScamIndicator,
  mergeAdminScamReport,
  promoteReportToScamRule,
  publishScamAlertFromReport,
  resolveAdminAlertAppeal,
  reviewAdminScamReport,
  submitAlertAppeal,
  submitScamReport,
  takedownScamAlert,
  getUserScamReportsAndReputation,
} from './scam-community.ts';
import {
  SCAM_CATEGORIES,
  SCAM_SHIELD_DISCLAIMER_EN,
  SCAM_SHIELD_DISCLAIMER_SW,
  addTrustedDomain,
  createOrUpdateScamRule,
  deleteScamRule,
  deleteTrustedDomain,
  getAdminScamStats,
  getUserScamHistory,
  getUserScamQuota,
  listScamRules,
  listTrustedDomains,
  runScamRuleTestConsole,
  runScamShieldCheck,
} from './scam-shield.ts';
import { getTrustSuiteConfig, updateTrustSuiteConfig, type TrustSuiteConfig } from './trust-flags.ts';
import { verifyConstantTimeSecret } from './trust-security.ts';

interface AuthReqLike extends express.Request {
  auth?: {
    user: {
      id: string;
      email?: string;
      isVerified?: boolean;
      role?: string;
    };
  };
}

function requireFlag(flagKey: keyof Pick<
  TrustSuiteConfig,
  | 'scam_shield_enabled'
  | 'scam_alerts_enabled'
  | 'verification_enabled'
  | 'chamas_enabled'
  | 'chama_reminders_enabled'
>) {
  return async (_req: express.Request, res: express.Response, next: express.NextFunction) => {
    try {
      const cfg = await getTrustSuiteConfig();
      if (!cfg[flagKey]) {
        res.status(403).json({ error: 'This feature is currently disabled.', code: 'FEATURE_DISABLED' });
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

// Simple per-endpoint in-memory rate limit for cron endpoints
const cronLastRun = new Map<string, number>();

function requireCronSecret(jobKey: string, minIntervalMs = 30_000) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const provided =
      typeof req.headers['x-cron-secret'] === 'string'
        ? req.headers['x-cron-secret']
        : typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ')
          ? req.headers.authorization.slice('Bearer '.length)
          : '';
    const expected = process.env.CRON_SECRET?.trim() || '';
    if (!verifyConstantTimeSecret(provided, expected)) {
      res.status(401).json({ error: 'Unauthorized cron request.' });
      return;
    }
    const now = Date.now();
    const prev = cronLastRun.get(jobKey) || 0;
    if (now - prev < minIntervalMs) {
      res.status(429).json({ error: 'Cron job invoked too frequently.' });
      return;
    }
    cronLastRun.set(jobKey, now);
    next();
  };
}

async function auditFromReq(
  req: AdminAuthenticatedRequest,
  action: string,
  targetType: string,
  targetId: string,
  before?: unknown,
  after?: unknown
) {
  const ctx = req.adminAuth;
  if (!ctx) return;
  await recordAuditLog({
    actorId: ctx.record.user.id,
    actorUsername: ctx.record.user.username || ctx.record.user.name,
    action,
    targetType,
    targetId,
    before,
    after,
    ip: getClientIp(req),
    userAgent: String(req.headers['user-agent'] || ''),
    requestId: getRequestId(req),
  }).catch(() => {});
}

export async function handleTrustPaystackMetadataWebhook(data: any): Promise<boolean> {
  const meta = data?.metadata && typeof data.metadata === 'object' ? data.metadata : null;
  const itemType = String(meta?.item_type || '').toLowerCase();
  const reference = typeof data?.reference === 'string' ? data.reference.trim() : '';
  const amount = Number(data?.amount || 0);
  const currency = String(data?.currency || 'KES').toUpperCase();
  if (!reference || currency !== 'KES' || !Number.isFinite(amount) || amount <= 0) return false;

  if (itemType === 'business_verification') {
    const applicationId = String(meta?.application_id || '');
    const userId = String(meta?.user_id || '');
    if (!applicationId || !userId) return false;
    await fulfillBusinessVerificationPayment({
      reference,
      applicationId,
      userId,
      verifiedAmountSubunits: Math.round(amount),
    });
    return true;
  }

  if (itemType === 'chama_plus') {
    const roomId = String(meta?.room_id || '');
    const userId = String(meta?.user_id || '');
    if (!roomId || !userId) return false;
    await fulfillChamaPlusPayment({
      roomId,
      userId,
      reference,
      verifiedAmountSubunits: Math.round(amount),
    });
    return true;
  }

  return false;
}

export function mountTrustSuiteRoutes(
  app: express.Express,
  deps: {
    requireAuth: express.RequestHandler;
    postSystemMessage?: (roomId: string, text: string) => Promise<void>;
    notifyRoomMembers?: (roomId: string, title: string, body: string) => Promise<number>;
  }
) {
  registerChamaHooks({
    postSystemMessage: deps.postSystemMessage,
    notifyRoomMembers: deps.notifyRoomMembers,
  });

  // =========================================================================
  // Public feature-flag bootstrap (safe booleans + public prices only)
  // =========================================================================
  app.get('/api/trust/flags', async (_req, res, next) => {
    try {
      const cfg = await getTrustSuiteConfig();
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        flags: {
          scam_shield_enabled: cfg.scam_shield_enabled,
          scam_alerts_enabled: cfg.scam_alerts_enabled,
          verification_enabled: cfg.verification_enabled,
          chamas_enabled: cfg.chamas_enabled,
          chama_reminders_enabled: cfg.chama_reminders_enabled,
          scam_rewards_enabled: cfg.scam_rewards_enabled,
        },
        pricing: {
          businessVerificationFeeKes: cfg.business_verification_fee_kes_subunits / 100,
          chamaPlusPriceKes: cfg.chama_plus_price_kes_subunits / 100,
          chamaFreeMemberLimit: cfg.chama_free_member_limit,
        },
        counties: KENYAN_COUNTIES,
        scamCategories: SCAM_CATEGORIES,
        businessCategories: BUSINESS_CATEGORIES,
        disclaimerEn: SCAM_SHIELD_DISCLAIMER_EN,
        disclaimerSw: SCAM_SHIELD_DISCLAIMER_SW,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/users/:userId/business-badge', async (req, res, next) => {
    try {
      const badge = await getActiveVerifiedBusinessBadge(String(req.params.userId || '').trim());
      res.json({ badge });
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // Phase 2: User Scam Shield
  // =========================================================================
  app.get(
    '/api/scam-shield/quota',
    requireFlag('scam_shield_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const quota = await getUserScamQuota(req.auth!.user.id, Boolean(req.auth!.user.isVerified));
        res.json(quota);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/scam-shield/check',
    requireFlag('scam_shield_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const out = await runScamShieldCheck({
          userId: req.auth!.user.id,
          isPremium: Boolean(req.auth!.user.isVerified),
          text: typeof req.body?.text === 'string' ? req.body.text : '',
        });
        if ('error' in out) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        res.json(out.result);
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    '/api/scam-shield/history',
    requireFlag('scam_shield_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const items = await getUserScamHistory(req.auth!.user.id);
        res.json({ items });
      } catch (err) {
        next(err);
      }
    }
  );

  // =========================================================================
  // Phase 3: Community Reports, County Alerts, Indicator Lookup & Appeals
  // =========================================================================
  app.post(
    '/api/scam-reports',
    requireFlag('scam_alerts_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const rawInd = String(req.body?.indicatorType || 'none');
        const indicatorType = ['phone', 'url', 'paybill', 'none'].includes(rawInd)
          ? (rawInd as 'phone' | 'url' | 'paybill' | 'none')
          : 'none';
        const out = await submitScamReport({
          reporterId: req.auth!.user.id,
          category: String(req.body?.category || 'other'),
          description: String(req.body?.description || ''),
          indicatorType,
          indicatorValue: typeof req.body?.indicatorValue === 'string' ? req.body.indicatorValue : '',
          county: typeof req.body?.county === 'string' ? req.body.county : 'National',
        });
        if ('error' in out) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        res.status(201).json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    '/api/scam-reports/me',
    requireFlag('scam_alerts_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const data = await getUserScamReportsAndReputation(req.auth!.user.id);
        res.json(data);
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    '/api/scam-alerts',
    requireFlag('scam_alerts_enabled'),
    deps.requireAuth,
    async (req, res, next) => {
      try {
        const alerts = await listPublicScamAlerts(
          typeof req.query.county === 'string' ? req.query.county : undefined
        );
        res.json({ alerts, counties: KENYAN_COUNTIES });
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    '/api/scam-alerts/lookup',
    requireFlag('scam_alerts_enabled'),
    deps.requireAuth,
    async (req, res, next) => {
      try {
        const data = await lookupScamIndicator(typeof req.query.q === 'string' ? req.query.q : '');
        res.json(data);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/scam-alerts/:id/appeal',
    requireFlag('scam_alerts_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const out = await submitAlertAppeal({
          alertId: String(req.params.id || '').trim(),
          appellantId: req.auth!.user.id,
          reason: String(req.body?.reason || ''),
          contactNote: typeof req.body?.contactNote === 'string' ? req.body.contactNote : '',
        });
        if ('error' in out) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        res.status(201).json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  // =========================================================================
  // Phase 4: Verified Businesses
  // =========================================================================
  app.post(
    '/api/verifications/phone/send-otp',
    requireFlag('verification_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const out = await sendBusinessPhoneOtp({
          userId: req.auth!.user.id,
          phone: String(req.body?.phone || ''),
        });
        if ('error' in out) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        res.json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/verifications/phone/verify-otp',
    requireFlag('verification_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const out = await verifyBusinessPhoneOtp({
          userId: req.auth!.user.id,
          phone: String(req.body?.phone || ''),
          code: String(req.body?.code || ''),
        });
        if ('error' in out) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        res.json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    '/api/verifications/me',
    requireFlag('verification_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const [applications, activeBadge, cfg] = await Promise.all([
          getUserBusinessVerifications(req.auth!.user.id),
          getActiveVerifiedBusinessBadge(req.auth!.user.id),
          getTrustSuiteConfig(),
        ]);
        res.json({
          applications,
          activeBadge,
          yearlyFeeKes: cfg.business_verification_fee_kes_subunits / 100,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/verifications/applications',
    requireFlag('verification_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const out = await createBusinessVerificationApplication({
          userId: req.auth!.user.id,
          businessName: String(req.body?.businessName || ''),
          category: String(req.body?.category || ''),
          county: String(req.body?.county || ''),
          registrationNumber: String(req.body?.registrationNumber || ''),
          phone: String(req.body?.phone || ''),
          links: Array.isArray(req.body?.links) ? req.body.links : [],
        });
        if ('error' in out) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        res.status(201).json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/verifications/applications/:id/checkout',
    requireFlag('verification_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const out = await initializeBusinessVerificationCheckout({
          userId: req.auth!.user.id,
          userEmail: req.auth!.user.email || '',
          applicationId: String(req.params.id || '').trim(),
          callbackUrl: typeof req.body?.callbackUrl === 'string' ? req.body.callbackUrl : undefined,
        });
        if ('error' in out) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        res.json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  // =========================================================================
  // Phase 5: Chama Rooms (Record-Keeping Only)
  // =========================================================================
  app.get('/api/chamas', requireFlag('chamas_enabled'), deps.requireAuth, async (req: AuthReqLike, res, next) => {
    try {
      const chamas = await listUserChamas(req.auth!.user.id);
      res.json({ chamas });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/chamas', requireFlag('chamas_enabled'), deps.requireAuth, async (req: AuthReqLike, res, next) => {
    try {
      const freq = String(req.body?.frequency || 'monthly');
      const frequency: ChamaFrequency =
        freq === 'weekly' || freq === 'biweekly' || freq === 'custom' ? freq : 'monthly';
      const mode: ChamaMode =
        req.body?.mode === 'pool' || req.body?.mode === 'goal' ? req.body.mode : 'rotation';
      const out = await createChamaRoom({
        creatorId: req.auth!.user.id,
        name: String(req.body?.name || ''),
        contributionMinor: Math.round(Number(req.body?.contributionKes || 0) * 100),
        frequency,
        startDate: String(req.body?.startDate || ''),
        mode,
        fineMinor: Math.round(Number(req.body?.fineKes || 0) * 100),
        graceDays: req.body?.graceDays !== undefined ? Number(req.body.graceDays) : undefined,
        goalTargetMinor: req.body?.goalTargetKes !== undefined ? Math.round(Number(req.body.goalTargetKes) * 100) : undefined,
        goalDeadline: typeof req.body?.goalDeadline === 'string' ? req.body.goalDeadline : undefined,
        isRegistered: Boolean(req.body?.isRegistered),
        registrationNumber: typeof req.body?.registrationNumber === 'string' ? req.body.registrationNumber : undefined,
        termLimitMonths: req.body?.termLimitMonths !== undefined ? Number(req.body.termLimitMonths) : undefined,
        quorumPct: req.body?.quorumPct !== undefined ? Number(req.body.quorumPct) : undefined,
        disputeResponseHours: req.body?.disputeResponseHours !== undefined ? Number(req.body.disputeResponseHours) : undefined,
        treasurerId: typeof req.body?.treasurerId === 'string' ? req.body.treasurerId : undefined,
        secretaryId: typeof req.body?.secretaryId === 'string' ? req.body.secretaryId : undefined,
      });
      if ('error' in out) {
        res.status(out.status).json({ error: out.error });
        return;
      }
      res.status(201).json(out);
    } catch (err) {
      next(err);
    }
  });

  app.get(
    '/api/chamas/room/:roomId/status',
    requireFlag('chamas_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const roomId = String(req.params.roomId || '').trim().toUpperCase();
        const status = await getChamaStatusForRoom(roomId, req.auth!.user.id);
        if (!status) {
          res.status(404).json({ error: 'Group not found or access denied.' });
          return;
        }
        res.json(status);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/chamas/room/:roomId/activate',
    requireFlag('chamas_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const roomId = String(req.params.roomId || '').trim().toUpperCase();
        const freq = String(req.body?.frequency || 'monthly');
        const frequency: ChamaFrequency =
          freq === 'weekly' || freq === 'biweekly' || freq === 'custom' ? freq : 'monthly';
        const mode: ChamaMode =
          req.body?.mode === 'pool' || req.body?.mode === 'goal' ? req.body.mode : 'rotation';
        const out = await activateChamaOnRoom({
          roomId,
          actorId: req.auth!.user.id,
          contributionMinor: Math.round(Number(req.body?.contributionKes || 0) * 100),
          frequency,
          startDate: typeof req.body?.startDate === 'string' ? req.body.startDate : undefined,
          mode,
          fineMinor: Math.round(Number(req.body?.fineKes || 0) * 100),
          graceDays: req.body?.graceDays !== undefined ? Number(req.body.graceDays) : undefined,
          goalTargetMinor:
            req.body?.goalTargetKes !== undefined
              ? Math.round(Number(req.body.goalTargetKes) * 100)
              : undefined,
          goalDeadline: typeof req.body?.goalDeadline === 'string' ? req.body.goalDeadline : undefined,
          isRegistered: Boolean(req.body?.isRegistered),
          registrationNumber:
            typeof req.body?.registrationNumber === 'string' ? req.body.registrationNumber : undefined,
          termLimitMonths:
            req.body?.termLimitMonths !== undefined ? Number(req.body.termLimitMonths) : undefined,
          quorumPct: req.body?.quorumPct !== undefined ? Number(req.body.quorumPct) : undefined,
          disputeResponseHours:
            req.body?.disputeResponseHours !== undefined
              ? Number(req.body.disputeResponseHours)
              : undefined,
          treasurerId: typeof req.body?.treasurerId === 'string' ? req.body.treasurerId : undefined,
          secretaryId: typeof req.body?.secretaryId === 'string' ? req.body.secretaryId : undefined,
        });
        if (out.ok === false) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        res.status(201).json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    '/api/chamas/:roomId',
    requireFlag('chamas_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const roomId = String(req.params.roomId || '').trim().toUpperCase();
        const details = await getChamaDetails(roomId, req.auth!.user.id);
        if (!details) {
          res.status(404).json({ error: 'Chama not found or access denied.' });
          return;
        }
        res.json(details);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/chamas/join',
    requireFlag('chamas_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const out = await requestJoinChamaByInvite({
          inviteCode: String(req.body?.inviteCode || ''),
          userId: req.auth!.user.id,
          acceptedRules: Boolean(req.body?.acceptedRules),
          note: typeof req.body?.note === 'string' ? req.body.note : '',
        });
        if ('error' in out) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        res.status(201).json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/chamas/:roomId/members',
    requireFlag('chamas_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const roomId = String(req.params.roomId || '').trim().toUpperCase();
        const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
        const out = username
          ? await addChamaMemberByUsername({ roomId, actorId: req.auth!.user.id, username })
          : await addChamaMember({
              roomId,
              actorId: req.auth!.user.id,
              memberId: String(req.body?.memberId || '').trim(),
            });
        if ('error' in out) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        res.json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    '/api/chamas/:roomId/ledger',
    requireFlag('chamas_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const roomId = String(req.params.roomId || '').trim().toUpperCase();
        const details = await getChamaDetails(roomId, req.auth!.user.id);
        if (!details) {
          res.status(404).json({ error: 'Chama not found or access denied.' });
          return;
        }
        const mineOnly = req.query.scope === 'mine';
        const entries = await listChamaLedgerEntries(roomId, mineOnly ? req.auth!.user.id : undefined);
        res.json({ entries });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/chamas/:roomId/ledger/contributions',
    requireFlag('chamas_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const roomId = String(req.params.roomId || '').trim().toUpperCase();
        const method =
          req.body?.method === 'cash' || req.body?.method === 'other' ? req.body.method : 'mpesa_ref';
        const out = await confirmContribution({
          roomId,
          actorId: req.auth!.user.id,
          memberId: String(req.body?.memberId || '').trim(),
          amountMinor: Math.round(Number(req.body?.amountKes || 0) * 100),
          method,
          referenceText: typeof req.body?.referenceText === 'string' ? req.body.referenceText : '',
          reason: typeof req.body?.reason === 'string' ? req.body.reason : '',
        });
        if ('error' in out) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        res.status(201).json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    '/api/chamas/:roomId/approvals',
    requireFlag('chamas_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const roomId = String(req.params.roomId || '').trim().toUpperCase();
        const details = await getChamaDetails(roomId, req.auth!.user.id);
        if (!details) {
          res.status(404).json({ error: 'Chama not found or access denied.' });
          return;
        }
        const requests = await listChamaApprovalRequests(roomId);
        res.json({ requests });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/chamas/:roomId/approvals',
    requireFlag('chamas_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const roomId = String(req.params.roomId || '').trim().toUpperCase();
        const rawKind = String(req.body?.kind || '');
        if (!['payout', 'expense', 'fine', 'officer_change', 'adjustment'].includes(rawKind)) {
          res.status(400).json({ error: 'Invalid approval request kind.' });
          return;
        }
        const payload =
          req.body?.payload && typeof req.body.payload === 'object' ? { ...req.body.payload } : {};
        if (payload.amountKes !== undefined && payload.amountMinor === undefined) {
          payload.amountMinor = Math.round(Number(payload.amountKes) * 100);
          delete payload.amountKes;
        }
        const out = await createChamaApprovalRequest({
          roomId,
          actorId: req.auth!.user.id,
          kind: rawKind as 'payout' | 'expense' | 'fine' | 'officer_change' | 'adjustment',
          payload,
          idempotencyKey:
            typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
        });
        if ('error' in out) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        res.status(201).json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/chamas/:roomId/approvals/:requestId/decide',
    requireFlag('chamas_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const roomId = String(req.params.roomId || '').trim().toUpperCase();
        const decision = req.body?.decision === 'reject' ? 'reject' : 'approve';
        const out = await decideChamaApprovalRequest({
          roomId,
          requestId: String(req.params.requestId || '').trim(),
          approverId: req.auth!.user.id,
          decision,
          note: typeof req.body?.note === 'string' ? req.body.note : '',
        });
        if ('error' in out) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        res.json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    '/api/chamas/:roomId/statement',
    requireFlag('chamas_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const roomId = String(req.params.roomId || '').trim().toUpperCase();
        const details = await getChamaDetails(roomId, req.auth!.user.id);
        if (!details) {
          res.status(404).json({ error: 'Chama not found or access denied.' });
          return;
        }
        const mineOnly = req.query.scope === 'mine';
        const format = String(req.query.format || 'json').toLowerCase();
        if ((format === 'csv' || format === 'html') && details.planTier !== 'plus' && !mineOnly) {
          res.status(403).json({
            error: 'Full group CSV/HTML exports require Chama Plus. Personal statements remain free.',
          });
          return;
        }
        const entries = await listChamaLedgerEntries(roomId, mineOnly ? req.auth!.user.id : undefined);
        if (format === 'csv') {
          res.setHeader('Content-Type', 'text/csv; charset=utf-8');
          res.setHeader('Content-Disposition', `attachment; filename="chama-${roomId}.csv"`);
          res.send(exportChamaStatementCsv(entries));
          return;
        }
        if (format === 'html') {
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.send(exportChamaStatementHtml(details.name, entries));
          return;
        }
        res.json({ chama: details, entries });
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    '/api/chamas/:roomId/disputes',
    requireFlag('chamas_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const roomId = String(req.params.roomId || '').trim().toUpperCase();
        const details = await getChamaDetails(roomId, req.auth!.user.id);
        if (!details) {
          res.status(404).json({ error: 'Chama not found or access denied.' });
          return;
        }
        const disputes = await listChamaDisputes(roomId);
        res.json({ disputes });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/chamas/:roomId/disputes',
    requireFlag('chamas_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const out = await raiseChamaDispute({
          roomId: String(req.params.roomId || '').trim().toUpperCase(),
          ledgerEntryId: String(req.body?.ledgerEntryId || '').trim(),
          raisedBy: req.auth!.user.id,
          reason: String(req.body?.reason || ''),
        });
        if ('error' in out) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        res.status(201).json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/chamas/:roomId/verify-chain',
    requireFlag('chamas_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const roomId = String(req.params.roomId || '').trim().toUpperCase();
        const details = await getChamaDetails(roomId, req.auth!.user.id);
        if (!details) {
          res.status(404).json({ error: 'Chama not found or access denied.' });
          return;
        }
        const result = await verifyChamaChainIntegrity(roomId);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/chamas/:roomId/plus/checkout',
    requireFlag('chamas_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const roomId = String(req.params.roomId || '').trim().toUpperCase();
        const details = await getChamaDetails(roomId, req.auth!.user.id);
        if (!details) {
          res.status(404).json({ error: 'Chama not found or access denied.' });
          return;
        }
        const allowed = await canPayChamaPlus(roomId, req.auth!.user.id);
        if (!allowed) {
          res.status(403).json({
            error: 'Only a group admin, Chama chair, or treasurer can pay for Chama Plus.',
          });
          return;
        }
        const out = await initializeChamaPlusCheckout({
          roomId,
          userId: req.auth!.user.id,
          userEmail: req.auth!.user.email || '',
          callbackUrl: typeof req.body?.callbackUrl === 'string' ? req.body.callbackUrl : undefined,
        });
        if ('error' in out) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        res.json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/chamas/:roomId/plus/mpesa-stk',
    requireFlag('chamas_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const roomId = String(req.params.roomId || '').trim().toUpperCase();
        const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
        if (!phone) {
          res.status(400).json({ error: 'Enter the M-Pesa phone number to receive the prompt.' });
          return;
        }
        const out = await initializeChamaPlusMpesaStk({
          roomId,
          userId: req.auth!.user.id,
          userEmail: req.auth!.user.email || '',
          phone,
        });
        if (out.ok === false) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        res.json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/chamas/:roomId/plus/wallet',
    requireFlag('chamas_enabled'),
    deps.requireAuth,
    async (req: AuthReqLike, res, next) => {
      try {
        const roomId = String(req.params.roomId || '').trim().toUpperCase();
        const out = await purchaseChamaPlusWithWallet({
          roomId,
          userId: req.auth!.user.id,
        });
        if (out.ok === false) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        res.json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  // =========================================================================
  // External Cron Endpoints (Render free sleeps -> secret-protected POSTs)
  // =========================================================================
  app.post(
    '/api/cron/chama-reminders',
    requireCronSecret('chama-reminders'),
    async (_req, res, next) => {
      try {
        const cfg = await getTrustSuiteConfig();
        if (!cfg.chamas_enabled || !cfg.chama_reminders_enabled) {
          res.json({ ok: true, skipped: true, reason: 'Reminders flag is off.' });
          return;
        }
        const stats = await runChamaRemindersCron();
        res.json({ ok: true, ...stats });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    '/api/cron/verification-expiry',
    requireCronSecret('verification-expiry'),
    async (_req, res, next) => {
      try {
        const cfg = await getTrustSuiteConfig();
        if (!cfg.verification_enabled) {
          res.json({ ok: true, skipped: true, reason: 'Verification flag is off.' });
          return;
        }
        const stats = await runVerificationExpiryCron();
        res.json({ ok: true, ...stats });
      } catch (err) {
        next(err);
      }
    }
  );

  // =========================================================================
  // Full Chama Lifecycle Endpoints (join, claims, swaps, payouts, recon, meetings, votes, disputes, exit, close)
  // =========================================================================

  app.get('/api/chamas/:roomId/lifecycle', requireFlag('chamas_enabled'), deps.requireAuth, async (req: AuthReqLike, res, next) => {
    try {
      const roomId = String(req.params.roomId || '').trim().toUpperCase();
      const details = await getChamaDetails(roomId, req.auth!.user.id);
      if (!details) return res.status(404).json({ error: 'Chama not found or access denied.' });
      const [joinRequests, claims, swaps, payoutConfirmations, reconciliations, meetings, votes, disputes] = await Promise.all([
        listChamaJoinRequests(roomId),
        listContributionClaims(roomId),
        listChamaTurnSwaps(roomId),
        listPayoutConfirmations(roomId),
        listChamaReconciliations(roomId),
        listChamaMeetings(roomId),
        listChamaVotes(roomId),
        listChamaDisputes(roomId),
      ]);
      res.json({ joinRequests, claims, swaps, payoutConfirmations, reconciliations, meetings, votes, disputes });
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/chamas/:roomId/constitution', requireFlag('chamas_enabled'), deps.requireAuth, async (req: AuthReqLike, res, next) => {
    try {
      const roomId = String(req.params.roomId || '').trim().toUpperCase();
      const out = await updateChamaConstitutionAndMeta({
        roomId,
        actorId: req.auth!.user.id,
        constitutionText: typeof req.body?.constitutionText === 'string' ? req.body.constitutionText : undefined,
        isRegistered: req.body?.isRegistered !== undefined ? Boolean(req.body.isRegistered) : undefined,
        registrationNumber: typeof req.body?.registrationNumber === 'string' ? req.body.registrationNumber : undefined,
        graceDays: req.body?.graceDays !== undefined ? Number(req.body.graceDays) : undefined,
        fineMinor: req.body?.fineKes !== undefined ? Math.round(Number(req.body.fineKes) * 100) : undefined,
      });
      if ('error' in out) return res.status(out.status).json({ error: out.error });
      res.json(out);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/chamas/:roomId/join-requests/:requestId/decide', requireFlag('chamas_enabled'), deps.requireAuth, async (req: AuthReqLike, res, next) => {
    try {
      const out = await decideChamaJoinRequest({
        roomId: String(req.params.roomId || '').trim().toUpperCase(),
        requestId: String(req.params.requestId || '').trim(),
        actorId: req.auth!.user.id,
        decision: req.body?.decision === 'reject' ? 'reject' : 'approve',
      });
      if ('error' in out) return res.status(out.status).json({ error: out.error });
      res.json(out);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/chamas/:roomId/claims', requireFlag('chamas_enabled'), deps.requireAuth, async (req: AuthReqLike, res, next) => {
    try {
      const method = req.body?.method === 'cash' ? 'cash' : req.body?.method === 'other' ? 'other' : 'mpesa_ref';
      const out = await submitContributionClaim({
        roomId: String(req.params.roomId || '').trim().toUpperCase(),
        memberId: req.auth!.user.id,
        amountMinor: Math.round(Number(req.body?.amountKes || 0) * 100),
        method,
        referenceText: String(req.body?.referenceText || ''),
        note: typeof req.body?.note === 'string' ? req.body.note : '',
      });
      if ('error' in out) return res.status(out.status).json({ error: out.error });
      res.status(201).json(out);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/chamas/:roomId/claims/:claimId/review', requireFlag('chamas_enabled'), deps.requireAuth, async (req: AuthReqLike, res, next) => {
    try {
      const out = await reviewContributionClaim({
        roomId: String(req.params.roomId || '').trim().toUpperCase(),
        claimId: String(req.params.claimId || '').trim(),
        actorId: req.auth!.user.id,
        decision: req.body?.decision === 'reject' ? 'reject' : 'confirm',
      });
      if ('error' in out) return res.status(out.status).json({ error: out.error });
      res.json(out);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/chamas/:roomId/swaps', requireFlag('chamas_enabled'), deps.requireAuth, async (req: AuthReqLike, res, next) => {
    try {
      const out = await requestTurnSwap({
        roomId: String(req.params.roomId || '').trim().toUpperCase(),
        requesterId: req.auth!.user.id,
        targetId: String(req.body?.targetId || '').trim(),
        reason: typeof req.body?.reason === 'string' ? req.body.reason : '',
      });
      if ('error' in out) return res.status(out.status).json({ error: out.error });
      res.status(201).json(out);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/chamas/:roomId/swaps/:swapId/respond', requireFlag('chamas_enabled'), deps.requireAuth, async (req: AuthReqLike, res, next) => {
    try {
      const out = await respondTurnSwap({
        roomId: String(req.params.roomId || '').trim().toUpperCase(),
        swapId: String(req.params.swapId || '').trim(),
        actorId: req.auth!.user.id,
        decision: req.body?.decision === 'decline' ? 'decline' : 'agree',
      });
      if ('error' in out) return res.status(out.status).json({ error: out.error });
      res.json(out);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/chamas/:roomId/swaps/:swapId/approve', requireFlag('chamas_enabled'), deps.requireAuth, async (req: AuthReqLike, res, next) => {
    try {
      const out = await approveTurnSwap({
        roomId: String(req.params.roomId || '').trim().toUpperCase(),
        swapId: String(req.params.swapId || '').trim(),
        actorId: req.auth!.user.id,
        decision: req.body?.decision === 'reject' ? 'reject' : 'approve',
      });
      if ('error' in out) return res.status(out.status).json({ error: out.error });
      res.json(out);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/chamas/:roomId/payouts/:confirmationId/confirm', requireFlag('chamas_enabled'), deps.requireAuth, async (req: AuthReqLike, res, next) => {
    try {
      const out = await confirmPayoutReceipt({
        roomId: String(req.params.roomId || '').trim().toUpperCase(),
        confirmationId: String(req.params.confirmationId || '').trim(),
        recipientId: req.auth!.user.id,
        received: Boolean(req.body?.received),
        note: typeof req.body?.note === 'string' ? req.body.note : '',
      });
      if ('error' in out) return res.status(out.status).json({ error: out.error });
      res.json(out);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/chamas/:roomId/reconciliations', requireFlag('chamas_enabled'), deps.requireAuth, async (req: AuthReqLike, res, next) => {
    try {
      const out = await submitChamaReconciliation({
        roomId: String(req.params.roomId || '').trim().toUpperCase(),
        actorId: req.auth!.user.id,
        periodKey: String(req.body?.periodKey || ''),
        reportedBalanceMinor: Math.round(Number(req.body?.reportedBalanceKes || 0) * 100),
        note: typeof req.body?.note === 'string' ? req.body.note : '',
      });
      if ('error' in out) return res.status(out.status).json({ error: out.error });
      res.json(out);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/chamas/:roomId/meetings', requireFlag('chamas_enabled'), deps.requireAuth, async (req: AuthReqLike, res, next) => {
    try {
      const out = await createChamaMeeting({
        roomId: String(req.params.roomId || '').trim().toUpperCase(),
        actorId: req.auth!.user.id,
        title: String(req.body?.title || ''),
        scheduledAt: Number(req.body?.scheduledAt || Date.parse(String(req.body?.scheduledDate || '')) || Date.now()),
        roomLink: typeof req.body?.roomLink === 'string' ? req.body.roomLink : '',
      });
      if ('error' in out) return res.status(out.status).json({ error: out.error });
      res.status(201).json(out);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/chamas/:roomId/meetings/:meetingId/minutes', requireFlag('chamas_enabled'), deps.requireAuth, async (req: AuthReqLike, res, next) => {
    try {
      const out = await postChamaMinutes({
        roomId: String(req.params.roomId || '').trim().toUpperCase(),
        meetingId: String(req.params.meetingId || '').trim(),
        actorId: req.auth!.user.id,
        minutesText: String(req.body?.minutesText || ''),
      });
      if ('error' in out) return res.status(out.status).json({ error: out.error });
      res.json(out);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/chamas/:roomId/votes', requireFlag('chamas_enabled'), deps.requireAuth, async (req: AuthReqLike, res, next) => {
    try {
      const kind = ['officer_change', 'rule_change', 'spending', 'dispute_escalation', 'election'].includes(String(req.body?.kind))
        ? req.body.kind
        : 'rule_change';
      const out = await createChamaVote({
        roomId: String(req.params.roomId || '').trim().toUpperCase(),
        actorId: req.auth!.user.id,
        kind,
        title: String(req.body?.title || ''),
        description: typeof req.body?.description === 'string' ? req.body.description : '',
        payload: req.body?.payload && typeof req.body.payload === 'object' ? req.body.payload : {},
      });
      if ('error' in out) return res.status(out.status).json({ error: out.error });
      res.status(201).json(out);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/chamas/:roomId/votes/:voteId/cast', requireFlag('chamas_enabled'), deps.requireAuth, async (req: AuthReqLike, res, next) => {
    try {
      const choice = req.body?.choice === 'no' ? 'no' : req.body?.choice === 'abstain' ? 'abstain' : 'yes';
      const out = await castChamaVote({
        roomId: String(req.params.roomId || '').trim().toUpperCase(),
        voteId: String(req.params.voteId || '').trim(),
        voterId: req.auth!.user.id,
        choice,
      });
      if ('error' in out) return res.status(out.status).json({ error: out.error });
      res.json(out);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/chamas/:roomId/votes/:voteId/close', requireFlag('chamas_enabled'), deps.requireAuth, async (req: AuthReqLike, res, next) => {
    try {
      const out = await closeChamaVote({
        roomId: String(req.params.roomId || '').trim().toUpperCase(),
        voteId: String(req.params.voteId || '').trim(),
        actorId: req.auth!.user.id,
      });
      if ('error' in out) return res.status(out.status).json({ error: out.error });
      res.json(out);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/chamas/:roomId/disputes/:disputeId/respond', requireFlag('chamas_enabled'), deps.requireAuth, async (req: AuthReqLike, res, next) => {
    try {
      const out = await respondToChamaDispute({
        roomId: String(req.params.roomId || '').trim().toUpperCase(),
        disputeId: String(req.params.disputeId || '').trim(),
        actorId: req.auth!.user.id,
        response: String(req.body?.response || ''),
        resolve: Boolean(req.body?.resolve),
      });
      if ('error' in out) return res.status(out.status).json({ error: out.error });
      res.json(out);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/chamas/:roomId/disputes/:disputeId/escalate', requireFlag('chamas_enabled'), deps.requireAuth, async (req: AuthReqLike, res, next) => {
    try {
      const out = await escalateChamaDispute({
        roomId: String(req.params.roomId || '').trim().toUpperCase(),
        disputeId: String(req.params.disputeId || '').trim(),
        actorId: req.auth!.user.id,
        target: req.body?.target === 'outside_mediation' ? 'outside_mediation' : 'room_vote',
      });
      if ('error' in out) return res.status(out.status).json({ error: out.error });
      res.json(out);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/chamas/:roomId/exit-share/:memberId', requireFlag('chamas_enabled'), deps.requireAuth, async (req: AuthReqLike, res, next) => {
    try {
      const roomId = String(req.params.roomId || '').trim().toUpperCase();
      const details = await getChamaDetails(roomId, req.auth!.user.id);
      if (!details) return res.status(404).json({ error: 'Chama not found or access denied.' });
      res.json(await calculateMemberExitShare(roomId, String(req.params.memberId || req.auth!.user.id)));
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/chamas/:roomId/close', requireFlag('chamas_enabled'), deps.requireAuth, async (req: AuthReqLike, res, next) => {
    try {
      const out = await closeChama({
        roomId: String(req.params.roomId || '').trim().toUpperCase(),
        actorId: req.auth!.user.id,
        reason: String(req.body?.reason || ''),
      });
      if ('error' in out) return res.status(out.status).json({ error: out.error });
      res.json(out);
    } catch (err) {
      next(err);
    }
  });
}

// =========================================================================
// Admin Trust, Scam Shield, Verification & Chama Router
// Mounted inside adminRouter under /api/admin/trust before the 404 handler.
// =========================================================================
export function createTrustAdminRouter(): express.Router {
  const adminRouter = express.Router();

  adminRouter.get('/config', requireAdminSession(), async (_req, res, next) => {
    try {
      res.json(await getTrustSuiteConfig());
    } catch (err) {
      next(err);
    }
  });

  adminRouter.patch(
    '/config',
    requirePermission('plans:write'),
    async (req: AdminAuthenticatedRequest, res, next) => {
      try {
        const out = await updateTrustSuiteConfig(req.body || {}, req.adminAuth!.record.user.id);
        if ('error' in out) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        await auditFromReq(req, 'trust.config.update', 'admin_settings', 'trust_suite_config', out.before, out.config);
        res.json(out.config);
      } catch (err) {
        next(err);
      }
    }
  );

  // Scam Shield rules, test console, domains & stats
  adminRouter.get('/scam/rules', requirePermission('scam:read'), async (_req, res, next) => {
    try {
      res.json({ rules: await listScamRules(false), categories: SCAM_CATEGORIES });
    } catch (err) {
      next(err);
    }
  });

  adminRouter.post(
    '/scam/rules',
    requirePermission('scam:rules:write'),
    async (req: AdminAuthenticatedRequest, res, next) => {
      try {
        const out = await createOrUpdateScamRule({
          id: typeof req.body?.id === 'string' ? req.body.id : undefined,
          category: String(req.body?.category || 'other'),
          patternType: req.body?.patternType === 'regex' ? 'regex' : 'keyword',
          pattern: String(req.body?.pattern || ''),
          weight: Number(req.body?.weight || 25),
          locale: req.body?.locale === 'en' || req.body?.locale === 'sw' ? req.body.locale : 'both',
          descriptionEn: String(req.body?.descriptionEn || ''),
          descriptionSw: String(req.body?.descriptionSw || ''),
          enabled: req.body?.enabled !== false,
          source: 'admin',
          actorId: req.adminAuth!.record.user.id,
        });
        if ('error' in out) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        await auditFromReq(req, 'scam.rule.upsert', 'scam_rule', out.id, undefined, {
          category: req.body?.category,
          patternType: req.body?.patternType,
          enabled: req.body?.enabled !== false,
        });
        res.status(201).json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  adminRouter.delete(
    '/scam/rules/:id',
    requirePermission('scam:rules:write'),
    async (req: AdminAuthenticatedRequest, res, next) => {
      try {
        const ok = await deleteScamRule(String(req.params.id || ''));
        if (!ok) {
          res.status(404).json({ error: 'Rule not found.' });
          return;
        }
        await auditFromReq(req, 'scam.rule.delete', 'scam_rule', String(req.params.id));
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  adminRouter.post('/scam/test', requirePermission('scam:read'), async (req, res, next) => {
    try {
      res.json(await runScamRuleTestConsole(String(req.body?.text || '')));
    } catch (err) {
      next(err);
    }
  });

  adminRouter.get('/scam/domains', requirePermission('scam:read'), async (_req, res, next) => {
    try {
      res.json({ domains: await listTrustedDomains(false) });
    } catch (err) {
      next(err);
    }
  });

  adminRouter.post(
    '/scam/domains',
    requirePermission('scam:rules:write'),
    async (req: AdminAuthenticatedRequest, res, next) => {
      try {
        const out = await addTrustedDomain({
          domain: String(req.body?.domain || ''),
          brandName: String(req.body?.brandName || ''),
          category: typeof req.body?.category === 'string' ? req.body.category : 'official',
          actorId: req.adminAuth!.record.user.id,
        });
        if ('error' in out) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        await auditFromReq(req, 'scam.domain.add', 'scam_trusted_domain', out.domain);
        res.status(201).json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  adminRouter.delete(
    '/scam/domains/:id',
    requirePermission('scam:rules:write'),
    async (req: AdminAuthenticatedRequest, res, next) => {
      try {
        const ok = await deleteTrustedDomain(String(req.params.id || ''));
        if (!ok) {
          res.status(404).json({ error: 'Domain not found.' });
          return;
        }
        await auditFromReq(req, 'scam.domain.delete', 'scam_trusted_domain', String(req.params.id));
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  adminRouter.get('/scam/stats', requirePermission('scam:read'), async (req, res, next) => {
    try {
      const days = Number(req.query.days || 14);
      res.json(await getAdminScamStats(Number.isFinite(days) ? days : 14));
    } catch (err) {
      next(err);
    }
  });

  // Scam reports, alerts, appeals
  adminRouter.get('/scam/reports', requirePermission('scam:reports:review'), async (req, res, next) => {
    try {
      const [reports, alertsAndAppeals] = await Promise.all([
        listAdminScamReports({
          status: typeof req.query.status === 'string' ? req.query.status : undefined,
          county: typeof req.query.county === 'string' ? req.query.county : undefined,
        }),
        listAdminScamAlertsAndAppeals(),
      ]);
      res.json({ reports, ...alertsAndAppeals, counties: KENYAN_COUNTIES });
    } catch (err) {
      next(err);
    }
  });

  adminRouter.patch(
    '/scam/reports/:id',
    requirePermission('scam:reports:review'),
    async (req: AdminAuthenticatedRequest, res, next) => {
      try {
        const action = req.body?.action === 'reject' ? 'reject' : 'approve';
        const out = await reviewAdminScamReport({
          reportId: String(req.params.id),
          action,
          reviewNote: typeof req.body?.reviewNote === 'string' ? req.body.reviewNote : '',
          actorId: req.adminAuth!.record.user.id,
        });
        if ('error' in out) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        await auditFromReq(req, `scam.report.${action}`, 'scam_report', String(req.params.id));
        res.json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  adminRouter.post(
    '/scam/reports/:id/merge',
    requirePermission('scam:reports:review'),
    async (req: AdminAuthenticatedRequest, res, next) => {
      try {
        const out = await mergeAdminScamReport({
          sourceReportId: String(req.params.id),
          targetReportId: String(req.body?.targetReportId || ''),
          actorId: req.adminAuth!.record.user.id,
        });
        if ('error' in out) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        await auditFromReq(req, 'scam.report.merge', 'scam_report', String(req.params.id), undefined, {
          targetReportId: req.body?.targetReportId,
        });
        res.json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  adminRouter.post(
    '/scam/reports/:id/publish-alert',
    requirePermission('alerts:publish'),
    async (req: AdminAuthenticatedRequest, res, next) => {
      try {
        const out = await publishScamAlertFromReport({
          reportId: String(req.params.id),
          county: typeof req.body?.county === 'string' ? req.body.county : undefined,
          summaryEn: String(req.body?.summaryEn || ''),
          summarySw: String(req.body?.summarySw || ''),
          actorId: req.adminAuth!.record.user.id,
        });
        if ('error' in out) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        await auditFromReq(req, 'scam.alert.publish', 'scam_alert', out.alertId, undefined, {
          reportCount: out.reportCount,
        });
        res.status(201).json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  adminRouter.post(
    '/scam/reports/:id/promote-rule',
    requirePermission('scam:rules:write'),
    async (req: AdminAuthenticatedRequest, res, next) => {
      try {
        const out = await promoteReportToScamRule({
          reportId: String(req.params.id),
          pattern: String(req.body?.pattern || ''),
          patternType: req.body?.patternType === 'regex' ? 'regex' : 'keyword',
          weight: Number(req.body?.weight || 30),
          descriptionEn: String(req.body?.descriptionEn || ''),
          descriptionSw: String(req.body?.descriptionSw || ''),
          actorId: req.adminAuth!.record.user.id,
        });
        if ('error' in out) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        const promotedId = 'ruleId' in out ? out.ruleId : out.id;
        await auditFromReq(req, 'scam.rule.promote', 'scam_rule', promotedId, undefined, {
          fromReportId: req.params.id,
        });
        res.status(201).json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  adminRouter.post(
    '/scam/alerts/:id/takedown',
    requirePermission('alerts:publish'),
    async (req: AdminAuthenticatedRequest, res, next) => {
      try {
        const ok = await takedownScamAlert({
          alertId: String(req.params.id),
          reason: String(req.body?.reason || ''),
          actorId: req.adminAuth!.record.user.id,
        });
        if (!ok) {
          res.status(404).json({ error: 'Alert not found or already taken down.' });
          return;
        }
        await auditFromReq(req, 'scam.alert.takedown', 'scam_alert', String(req.params.id));
        res.json({ ok: true });
      } catch (err) {
        next(err);
      }
    }
  );

  adminRouter.patch(
    '/scam/appeals/:id',
    requirePermission('alerts:publish'),
    async (req: AdminAuthenticatedRequest, res, next) => {
      try {
        const decision = req.body?.decision === 'overturned' ? 'overturned' : 'upheld';
        const out = await resolveAdminAlertAppeal({
          appealId: String(req.params.id),
          decision,
          reviewNote: String(req.body?.reviewNote || ''),
          actorId: req.adminAuth!.record.user.id,
        });
        if ('error' in out) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        await auditFromReq(req, `scam.appeal.${decision}`, 'scam_appeal', String(req.params.id));
        res.json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  // Business verifications admin
  adminRouter.get('/verifications', requirePermission('verification:review'), async (req, res, next) => {
    try {
      const status = typeof req.query.status === 'string' ? req.query.status : undefined;
      res.json({ items: await listAdminBusinessVerifications(status) });
    } catch (err) {
      next(err);
    }
  });

  for (const act of ['approve', 'reject', 'request_changes'] as const) {
    adminRouter.post(
      `/verifications/:id/${act}`,
      requirePermission('verification:review'),
      async (req: AdminAuthenticatedRequest, res, next) => {
        try {
          const out = await reviewAdminBusinessVerification({
            id: String(req.params.id),
            action: act,
            reason: typeof req.body?.reason === 'string' ? req.body.reason : '',
            actorId: req.adminAuth!.record.user.id,
          });
          if ('error' in out) {
            res.status(out.status).json({ error: out.error });
            return;
          }
          await auditFromReq(req, `verification.${act}`, 'business_verification', String(req.params.id));
          res.json(out);
        } catch (err) {
          next(err);
        }
      }
    );
  }

  adminRouter.post(
    '/verifications/:id/revoke',
    requirePermission('verification:revoke'),
    async (req: AdminAuthenticatedRequest, res, next) => {
      try {
        const out = await reviewAdminBusinessVerification({
          id: String(req.params.id),
          action: 'revoke',
          reason: typeof req.body?.reason === 'string' ? req.body.reason : '',
          actorId: req.adminAuth!.record.user.id,
        });
        if ('error' in out) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        await auditFromReq(req, 'verification.revoke', 'business_verification', String(req.params.id));
        res.json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  // Chamas admin (metadata only by default; inspect requires reason + re-auth + dispute/report + audit)
  adminRouter.get('/chamas', requirePermission('chamas:read'), async (_req, res, next) => {
    try {
      res.json(await getAdminChamasOverview());
    } catch (err) {
      next(err);
    }
  });

  adminRouter.post(
    '/chamas/:roomId/suspend',
    requirePermission('chamas:suspend'),
    async (req: AdminAuthenticatedRequest, res, next) => {
      try {
        const roomId = String(req.params.roomId || '').trim().toUpperCase();
        const out = await setChamaSuspensionStatus({
          roomId,
          suspended: true,
          reason: String(req.body?.reason || ''),
          actorId: req.adminAuth!.record.user.id,
        });
        if ('error' in out) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        await auditFromReq(req, 'chama.suspend', 'room', roomId, undefined, { reason: req.body?.reason });
        res.json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  adminRouter.post(
    '/chamas/:roomId/unsuspend',
    requirePermission('chamas:suspend'),
    async (req: AdminAuthenticatedRequest, res, next) => {
      try {
        const roomId = String(req.params.roomId || '').trim().toUpperCase();
        const out = await setChamaSuspensionStatus({
          roomId,
          suspended: false,
          reason: '',
          actorId: req.adminAuth!.record.user.id,
        });
        if ('error' in out) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        await auditFromReq(req, 'chama.unsuspend', 'room', roomId);
        res.json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  adminRouter.post(
    '/chamas/:roomId/inspect',
    requirePermission('chamas:inspect'),
    requireRecentPasswordAuth(),
    async (req: AdminAuthenticatedRequest, res, next) => {
      try {
        const roomId = String(req.params.roomId || '').trim().toUpperCase();
        const out = await inspectChamaLedgerForDispute({
          adminId: req.adminAuth!.record.user.id,
          roomId,
          disputeOrReportId: String(req.body?.disputeOrReportId || ''),
          reason: String(req.body?.reason || ''),
        });
        if ('error' in out) {
          res.status(out.status).json({ error: out.error });
          return;
        }
        await auditFromReq(req, 'chama.ledger.inspect', 'room', roomId, undefined, {
          disputeOrReportId: req.body?.disputeOrReportId,
          reason: req.body?.reason,
          entryCount: out.entries.length,
        });
        res.json(out);
      } catch (err) {
        next(err);
      }
    }
  );

  return adminRouter;
}
