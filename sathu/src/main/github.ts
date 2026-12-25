import type { PushResult } from '../shared/api'
import { askCredential, getStatus, publish, reportCredential } from './git.ts'
import { parseRemoteUrl } from './validate.ts'

const API = 'https://api.github.com/user/repos'

/**
 * Makes a repo in the user's own GitHub account and pushes `branch` to it.
 * The login comes from Git Credential Manager, like for any push. It is used for this
 * one request, and is not stored, logged or shown.
 */
export async function createAndPublish(
  repo: string,
  branch: string,
  { name, isPrivate }: { name: string; isPrivate: boolean },
  request: typeof fetch
): Promise<PushResult> {
  const fail = (message: string): PushResult => ({ ok: false, reason: 'other', message })
  // Checked first, so that nothing is made on GitHub that could not be used.
  const { branch: current, head, hasOrigin } = await getStatus(repo)
  if (hasOrigin) return fail('repo นี้มี remote ชื่อ origin อยู่แล้ว')
  if (!head) return fail('ยังไม่มี commit ให้ push')
  if (current !== branch) return fail('branch เปลี่ยนไปแล้ว ดูข้อมูลล่าสุดแล้วลองใหม่')

  const credential = await askCredential(repo, 'github.com')
  let response: Response
  let body: { clone_url?: unknown; message?: unknown; errors?: { message?: unknown }[] }
  try {
    response = await request(API, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${credential.password}`,
        'Content-Type': 'application/json',
        'User-Agent': 'sathu',
        'X-GitHub-Api-Version': '2022-11-28'
      },
      body: JSON.stringify({ name, private: isPrivate }),
      // The login must not follow a redirect to another place.
      redirect: 'error',
      signal: AbortSignal.timeout(60_000)
    })
    body = (await response.json().catch(() => ({}))) as typeof body
  } catch (err) {
    return fail(`ติดต่อ GitHub ไม่ได้ เช็คอินเทอร์เน็ตแล้วลองใหม่ ถ้าลองแล้วขึ้นว่ามีชื่อนี้อยู่ แปลว่า repo ถูกสร้างไปแล้ว (${err instanceof Error ? err.message : err})`)
  }

  if (response.status === 401) {
    // Git does the same after a push with a login that no longer works. The next try asks for a new one.
    await reportCredential(repo, 'reject', credential)
    return fail('GitHub ไม่รับ login ที่จำไว้ กด Push อีกครั้งเพื่อ login ใหม่')
  }
  if (response.status !== 201) {
    const reasons = [body.message, ...(body.errors ?? []).map((error) => error.message)].filter((text) => typeof text === 'string')
    if (response.status === 422 && /already exists/i.test(reasons.join())) return fail(`บัญชี GitHub ของคุณมี repo ชื่อ ${name} อยู่แล้ว ใช้ชื่ออื่น หรือเลือก "มี repo อยู่แล้ว"`)
    if (response.status === 403 || response.status === 404) {
      return fail(`login นี้ไม่มีสิทธิ์สร้าง repo ให้สร้างบนเว็บแล้วเลือก "มี repo อยู่แล้ว" แทน (GitHub: ${reasons.join(', ')})`)
    }
    return fail(`GitHub สร้าง repo ไม่ได้ (${response.status}: ${reasons.join(', ')})`)
  }
  // The repo exists now, so nothing may stop it from being connected. The push reports a login problem itself.
  await reportCredential(repo, 'approve', credential).catch(() => {})

  const url = parseRemoteUrl(body.clone_url)
  const result = await publish(repo, branch, url, true)
  return result.ok ? result : { ...result, message: `สร้าง ${url} แล้ว แต่ยัง push ไม่สำเร็จ กด Push เพื่อลองอีกครั้ง\n${result.message}` }
}
