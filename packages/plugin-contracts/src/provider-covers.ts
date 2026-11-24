/** Standard cover provider 1.0.0. Decoded images are limited to 32 KiB. */
export interface ProviderCoverRequest {trackId:string}
export interface ProviderCoverImage {mimeType:'image/jpeg'|'image/png'|'image/webp';data:string}
