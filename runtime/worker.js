import {metadata, assets} from './content.js';
import {serveDesk} from './server.js';

export default {
  fetch(request, env) {
    return serveDesk(request, {
      db: env.DB,
      ownerId: env.DESK_OWNER_ID?.trim(),
      ownerEmail: env.DESK_OWNER_EMAIL?.trim().toLowerCase(),
      metadata,
      getAsset(path) {
        const asset = Object.hasOwn(assets, path) ? assets[path] : null;
        if (!asset) return null;
        return {contentType: asset.contentType, body: Uint8Array.from(atob(asset.data), c => c.charCodeAt(0))};
      },
    });
  },
};
