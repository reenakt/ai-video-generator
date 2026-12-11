const instagramGraph = 'https://graph.facebook.com';

export function reelPermalink(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'https:' || !['instagram.com', 'www.instagram.com'].includes(url.host) ||
      url.username || url.password) return null;
  const match = /^\/reel\/([\w-]+)\/?$/u.exec(url.pathname);
  return match ? `https://www.instagram.com/reel/${match[1]}/` : null;
}

function id(value) {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    throw new Error('Instagram returned or received an invalid ID.');
  }
  return value;
}

export function instagramPublishing({accessToken, version = 'v27.0', fetcher = fetch}) {
  if (!accessToken?.trim() || !/^v\d+\.0$/.test(version)) {
    throw new Error('Configure an Instagram access token and Graph API version.');
  }

  async function request(path, {fields, body, query} = {}) {
    const url = new URL(`/${version}/${path}`, instagramGraph);
    if (fields) url.searchParams.set('fields', fields);
    for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, value);
    const response = await fetcher(url, {
      method: body ? 'POST' : 'GET',
      headers: {Authorization: `Bearer ${accessToken}`, ...(body && {'Content-Type': 'application/json'})},
      body: body && JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload || payload.error) {
      const error = new Error(`Instagram request failed (HTTP ${response.status}).`);
      error.providerCode = Number.isInteger(payload?.error?.code) ? payload.error.code : undefined;
      error.rejected = error.providerCode !== undefined && [400, 401, 403, 429].includes(response.status);
      throw error;
    }
    return payload;
  }

  return {
    async account(username, expectedId) {
      const {data} = await request('me/assigned_instagram_accounts', {fields: 'id,username'});
      const account = data?.find(entry => expectedId
        ? entry.id === expectedId : entry.username?.toLowerCase() === username.toLowerCase());
      if (!account) throw new Error('The token does not list the requested Instagram account.');
      return {id: id(account.id), username: account.username};
    },
    async publishingAllowance(accountId) {
      const {data} = await request(`${id(accountId)}/content_publishing_limit`, {
        fields: 'quota_usage,config',
      });
      const entry = data?.[0];
      const used = entry?.quota_usage;
      const limit = entry?.config?.quota_total;
      if (!Number.isInteger(used) || used < 0 || !Number.isInteger(limit) || limit < 1) {
        throw new Error('Instagram publishing allowance could not be verified.');
      }
      return {used, limit, available: Math.max(0, limit - used)};
    },
    async createReel(accountId, {videoUrl, caption = ''}) {
      const url = new URL(videoUrl);
      if (url.protocol !== 'https:' || url.username || url.password) {
        throw new Error('Instagram needs an HTTPS video URL.');
      }
      const result = await request(`${id(accountId)}/media`, {
        body: {media_type: 'REELS', video_url: url.href, caption},
      });
      return id(result.id);
    },
    async containerStatus(containerId) {
      const result = await request(id(containerId), {fields: 'status_code'});
      return result.status_code;
    },
    async publishReel(accountId, containerId) {
      const result = await request(`${id(accountId)}/media_publish`, {
        body: {creation_id: id(containerId)},
      });
      return id(result.id);
    },
    async permalink(mediaId) {
      const result = await request(id(mediaId), {fields: 'permalink'});
      const permalink = reelPermalink(result.permalink);
      if (!permalink) throw new Error('Instagram did not return a Reel link.');
      return permalink;
    },
    async findReel(accountId, permalink) {
      let after;
      for (let page = 0; page < 3; page++) {
        const {data, paging} = await request(`${id(accountId)}/media`, {
          fields: 'id,permalink,media_product_type',
          query: {limit: '50', ...(after && {after})},
        });
        const media = data?.find(item => item.media_product_type === 'REELS' && reelPermalink(item.permalink) === permalink);
        if (media) return id(media.id);
        const next = paging?.next && paging?.cursors?.after;
        if (!next || next === after) break;
        after = next;
      }
      return null;
    },
  };
}
