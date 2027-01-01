/** The public address of this installation. Also used by parts that run in the browser, so it reads nothing of the request. */
const WEB = process.env.WEB_ORIGIN ?? process.env.NEXT_PUBLIC_WEB_ORIGIN ?? "https://sampbidx.sampledge.com";
export const siteUrl = (path = "/") => new URL(path, WEB).toString();
