package trust

import "testing"

func TestStrictVersionOrder(t *testing.T) {
	order := []string{"v0.4.0", "v0.4.1-preview.1", "v0.4.1-preview.15", "v0.4.1", "v0.4.2-preview.1", "v0.4.11", "v1.0.0-preview.2", "v1.0.0"}
	for i, a := range order {
		for j, b := range order {
			if Newer(a, b) != (i > j) {
				t.Fatalf("version order %s and %s", a, b)
			}
		}
	}
	for _, bad := range []string{"v0.4.1-preview", "v0.4.1-preview.0", "v0.4.1-preview.01", "v0.4.01-preview.3", "v0.4.2-rc.1", "v0.4.2-preview.100000000", "v1.0.0-preview.1+text", "v1.0.0-preview.1/asset", "v1.0.0\n"} {
		if Newer(bad, order[0]) || Newer(order[7], bad) {
			t.Fatal("noncanonical version", bad)
		}
	}
}
