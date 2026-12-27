import { createParamDecorator, SetMetadata, type ExecutionContext } from "@nestjs/common";
import type { ExternalWorkspace } from "@prisma/client";
import { EXT_PATH, type ExtSide } from "@sampbidx/core";
import type { AuthUser } from "../common/context";

export const EXT_COOKIE = "sbx_ext";
export const EXT_SESSION_HOURS = 12;
export const EXT_IDLE_MINUTES = Number(process.env.EXTERNAL_IDLE_MINUTES ?? 120);

/** Somebody of a client or vendor who is signed in to one workspace. This is never a user of the organisation. */
export interface ExtUser {
  id: string; tenantId: string; workspaceId: string; side: ExtSide; companyId: string;
  name: string; email: string; username: string; permissions: string[]; sessionId: string; stage: string; ip: string;
  ws: ExternalWorkspace & { company: { name: string; logoUrl: string | null } };
}

export const EXT_OPEN = "sbx:ext-open";
export const EXT_STAGES = "sbx:ext-stages";
export const EXT_NEEDS = "sbx:ext-needs";
export const EXT_ONLY = "sbx:ext-side";
/** Works before signing in: the sign-in page itself. */
export const ExtOpen = () => SetMetadata(EXT_OPEN, true);
/** Also works while a password or code is still missing. */
export const ExtStages = (...s: string[]) => SetMetadata(EXT_STAGES, s);
/** One of these permissions is enough. */
export const ExtNeeds = (...p: string[]) => SetMetadata(EXT_NEEDS, p);
export const ExtSideOnly = (s: ExtSide) => SetMetadata(EXT_ONLY, s);
export const Ext = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().ext as ExtUser);

export const webOrigin = () => process.env.WEB_ORIGIN ?? "http://localhost:3000";
export const workspaceUrl = (w: { side: string; slug: string }, path = "") => `${webOrigin()}/${EXT_PATH[w.side as ExtSide]}/${w.slug}${path}`;
/** Written to the activity log as a person outside the organisation: named, but without a user id. */
export const extActor = (x: Pick<ExtUser, "email" | "name" | "tenantId" | "ws">) => ({ id: null as unknown as string, email: x.email, tenantId: x.tenantId, name: `${x.name} (${x.ws.company.name})`, level: "external" as AuthUser["level"] });
