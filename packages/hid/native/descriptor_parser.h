#ifndef EVEREST_DESCRIPTOR_PARSER_H
#define EVEREST_DESCRIPTOR_PARSER_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/**
 * Extracted top-level HID collection metadata from a raw USB HID report descriptor.
 */
typedef struct {
    uint16_t usage_page;
    uint16_t usage;
    int found;
} everest_hid_usage_t;

/**
 * Parse a raw HID report descriptor to extract the first top-level Usage Page
 * (global item 0x04) and Usage (local item 0x08).
 *
 * Strictly bounds-checked against `length` so truncated or malformed descriptors
 * never read out of bounds.
 *
 * @param desc    Pointer to report descriptor bytes.
 * @param length  Number of bytes in `desc`.
 * @param out     Output struct receiving the parsed usage page and usage.
 * @return        0 if a valid Usage Page/Usage pair was found, -1 otherwise.
 */
int everest_parse_hid_usage(const uint8_t *desc, size_t length, everest_hid_usage_t *out);

#ifdef __cplusplus
}
#endif

#endif /* EVEREST_DESCRIPTOR_PARSER_H */
