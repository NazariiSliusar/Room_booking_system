import unittest

import numpy as np

import counter


def instance(h, w, y0, y1, x0, x1):
    m = np.zeros((h, w), np.float32)
    m[y0:y1, x0:x1] = 1
    return m


class CounterTest(unittest.TestCase):
    def test_colleague_counter_counts_blobs_and_skips_noise(self):
        mask = np.zeros((40, 60), np.uint8)
        mask[5:20, 5:20] = 255
        mask[5:20, 30:45] = 255
        mask[30:33, 50:53] = 255
        self.assertEqual(counter.count_mask(mask), 2)

    def test_empty_mask_is_zero(self):
        self.assertEqual(counter.count_mask(np.zeros((40, 60), np.uint8)), 0)

    def test_touching_people_stay_separate(self):
        masks = np.stack([instance(40, 60, 5, 35, 5, 30), instance(40, 60, 5, 35, 30, 55)])
        self.assertEqual(counter.count_mask(counter.mask_from_instances(masks)), 2)

    def test_no_instances_is_empty_mask(self):
        mask = counter.mask_from_instances(np.zeros((0, 40, 60), np.float32), (40, 60))
        self.assertEqual(mask.shape, (40, 60))
        self.assertEqual(counter.count_mask(mask), 0)


if __name__ == "__main__":
    unittest.main()
