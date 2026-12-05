update storage.buckets
set allowed_mime_types = array(
  select distinct mime_type
  from unnest(
    coalesce(allowed_mime_types, array[]::text[]) ||
    array[
      'image/heic',
      'image/heif',
      'image/avif',
      'image/bmp',
      'image/tiff',
      'image/vnd.adobe.photoshop',
      'application/illustrator',
      'application/vnd.adobe.illustrator',
      'application/eps',
      'application/vnd.ms-powerpoint',
      'application/vnd.ms-excel'
    ]::text[]
  ) as mime_type
  order by mime_type
)
where id = 'khial-order-files';