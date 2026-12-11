// A small tree of script classes, in the shape of `api/schema/scripts/`, for the script tests.
export const IMAGING = 'pyobs.robotic.scripts.imaging.imaging.ImagingScript'
export const LOG = 'pyobs.robotic.scripts.utils.log.LogScript'
export const tree = {
  imaging: {
    imaging: {
      ImagingScript: {
        class: IMAGING,
        schema: {
          type: 'object',
          description: 'Take images.',
          properties: {
            count: { type: 'integer', default: 1, minimum: 1 },
            filter: { type: 'string', default: 'V' },
            configs: { type: 'array', items: { $ref: '#/$defs/Cfg' }, default: [] },
          },
          $defs: { Cfg: { type: 'object', properties: { exptime: { type: 'number', default: 10 } } } },
        },
      },
    },
  },
  utils: { log: { LogScript: { class: LOG, schema: { type: 'object', properties: { message: { type: 'string', default: '' } } } } } },
  $polymorphic: {},
  $aliases: { 'pyobs.robotic.scripts.imaging.ImagingScript': IMAGING },
}
