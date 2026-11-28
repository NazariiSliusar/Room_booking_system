import unittest

import numpy as np

import counter


def instance(h, w, y0, y1, x0, x1):
    m = np.zeros((h, w), np.float32)
    m[y0:y1, x0:x1] = 1
    return m


class CounterTest(unittest.TestCase):
    def test_count_is_average_of_last_frames_rounded_up(self):
        counter._recent.clear()
        self.assertEqual([counter.smooth(n) for n in (3, 4, 3, 3, 3)], [3, 4, 4, 4, 4])  # 3.2 -> 4
        self.assertEqual([counter.smooth(n) for n in (3, 3)], [4, 3])  # the 4 leaves the 5-frame window
        counter._recent.clear()

    def test_colleague_counter_counts_blobs_and_skips_noise(self):
        mask = np.zeros((40, 60), np.uint8)
        mask[5:20, 5:20] = 255
        mask[5:20, 30:45] = 255
        mask[30:33, 50:53] = 255
        self.assertEqual(counter.count_mask(mask), 2)

    def test_many_blobs_do_not_overflow_labels(self):
        mask = np.zeros((150, 200), np.uint8)
        for y in range(0, 150, 10):
            for x in range(0, 200, 10):
                mask[y:y + 7, x:x + 7] = 255
        self.assertEqual(counter.count_mask(mask), 300)

    def test_empty_mask_is_zero(self):
        self.assertEqual(counter.count_mask(np.zeros((40, 60), np.uint8)), 0)

    def test_touching_people_stay_separate(self):
        masks = np.stack([instance(40, 60, 5, 35, 5, 30), instance(40, 60, 5, 35, 30, 55)])
        self.assertEqual(counter.count_mask(counter.mask_from_instances(masks)), 2)

    def test_overlapping_people_stay_separate(self):
        masks = np.stack([instance(40, 60, 5, 35, 5, 35), instance(40, 60, 5, 35, 20, 55)])
        self.assertEqual(counter.count_mask(counter.mask_from_instances(masks)), 2)

    def test_person_behind_another_still_counts(self):
        masks = np.stack([instance(40, 60, 2, 38, 10, 50), instance(40, 60, 10, 38, 20, 40)])
        self.assertEqual(counter.count_mask(counter.mask_from_instances(masks)), 2)

    def test_person_split_by_someone_in_front_counts_once(self):
        masks = np.stack([instance(40, 60, 2, 38, 5, 55), instance(40, 60, 0, 40, 25, 35)])
        self.assertEqual(counter.count_mask(counter.mask_from_instances(masks)), 2)

    def test_no_instances_is_empty_mask(self):
        mask = counter.mask_from_instances(np.zeros((0, 40, 60), np.float32), (40, 60))
        self.assertEqual(mask.shape, (40, 60))
        self.assertEqual(counter.count_mask(mask), 0)


if __name__ == "__main__":
    unittest.main()
