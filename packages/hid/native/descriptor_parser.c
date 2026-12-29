#include "descriptor_parser.h"

/**
 * Read a little-endian unsigned value of 0, 1, 2, or 4 bytes per HID 1.11 §6.2.2.2.
 */
static uint32_t read_item_value(const uint8_t *data, size_t size) {
    uint32_t value = 0U;
    size_t i;
    for (i = 0U; i < size; i++) {
        value |= ((uint32_t)data[i]) << (i * 8U);
    }
    return value;
}

int everest_parse_hid_usage(const uint8_t *desc, size_t length, everest_hid_usage_t *out) {
    size_t pos = 0U;
    int have_usage_page = 0;
    int have_usage = 0;
    uint16_t usage_page = 0U;
    uint16_t usage = 0U;

    if (out == NULL) {
        return -1;
    }
    out->usage_page = 0U;
    out->usage = 0U;
    out->found = 0;

    if (desc == NULL || length == 0U) {
        return -1;
    }

    while (pos < length) {
        uint8_t prefix = desc[pos++];
        size_t data_len;
        uint8_t item_type;
        uint8_t item_tag;

        /* Long item (0xFE) per HID 1.11 §6.2.2.3 */
        if (prefix == 0xFEU) {
            if (pos + 2U > length) {
                break;
            }
            data_len = (size_t)desc[pos];
            pos += 2U; /* skip bDataSize and bLongItemTag */
            if (pos + data_len > length) {
                break;
            }
            pos += data_len;
            continue;
        }

        /* Short item size encoding: 0 -> 0, 1 -> 1, 2 -> 2, 3 -> 4 bytes */
        switch (prefix & 0x03U) {
            case 0U: data_len = 0U; break;
            case 1U: data_len = 1U; break;
            case 2U: data_len = 2U; break;
            default: data_len = 4U; break;
        }

        if (pos + data_len > length) {
            break;
        }

        item_type = (uint8_t)((prefix >> 2U) & 0x03U);
        item_tag = (uint8_t)((prefix >> 4U) & 0x0FU);

        if (item_type == 1U && item_tag == 0U && !have_usage_page) {
            /* Global item: Usage Page */
            usage_page = (uint16_t)(read_item_value(&desc[pos], data_len) & 0xFFFFU);
            have_usage_page = 1;
        } else if (item_type == 2U && item_tag == 0U && !have_usage) {
            /* Local item: Usage */
            usage = (uint16_t)(read_item_value(&desc[pos], data_len) & 0xFFFFU);
            have_usage = 1;
        } else if (item_type == 0U && item_tag == 0x0AU) {
            /* Main item: Collection (stops at first complete top-level collection) */
            if (have_usage_page && have_usage) {
                out->usage_page = usage_page;
                out->usage = usage;
                out->found = 1;
                return 0;
            }
        }

        pos += data_len;
    }

    if (have_usage_page) {
        out->usage_page = usage_page;
        out->usage = usage;
        out->found = 1;
        return 0;
    }

    return -1;
}
