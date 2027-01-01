import { applyDecorators, SetMetadata, createParamDecorator, ExecutionContext } from "@nestjs/common";
import type { AccessLevel } from "@sampbidx/core";

export const IS_PUBLIC = "sbx:public";
export const SERVER_TO_SERVER = "sbx:s2s";
export const PLATFORM_ONLY = "sbx:platform";
export const FEATURE = "sbx:feature";
export const SUPER_ONLY = "sbx:super";
export const ALLOW_STAGES = "sbx:stages";

/** No session needed. */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Console Admin only. */
export const Platform = () => SetMetadata(PLATFORM_ONLY, true);
/** Super Admins of the organisation only. */
export const SuperOnly = () => SetMetadata(SUPER_ONLY, true);
/** The user's effective access to the feature must be at least this level. */
export const RequireFeature = (key: string, level: AccessLevel = "view") => SetMetadata(FEATURE, { key, level });
/** Allow a session that is still in a restricted stage (e.g. must change password). */
export const AllowStages = (...stages: string[]) => SetMetadata(ALLOW_STAGES, stages);

export const WHEN_LOCKED = "sbx:when-locked";
/** Still works after the client's subscription ended and its workspaces locked (account, renewal, support). */
export const AllowWhenLocked = () => SetMetadata(WHEN_LOCKED, true);

export const PASSIVE = "sbx:passive";
/** Sent by the page itself, not by the person: it does not count as use of the session, so idle limits still end it. */
export const Passive = () => SetMetadata(PASSIVE, true);

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().user);

/** Public form that another website sends the browser to. It cannot carry the CSRF header, so the handler itself must check the Origin header. */
export const OriginChecked = () => applyDecorators(SetMetadata(IS_PUBLIC, true), SetMetadata(SERVER_TO_SERVER, true));

/** Public endpoint called by another server and authenticated by a request signature, not a browser cookie. Exempt from the browser CSRF header. */
export const ServerToServer = () => applyDecorators(SetMetadata(IS_PUBLIC, true), SetMetadata(SERVER_TO_SERVER, true));
