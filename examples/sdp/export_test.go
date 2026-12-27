// Copy this test file into the pinned SDP checkout's internal/serve/httphandler.
// Only run against a disposable local database. No live payment is submitted.
package httphandler

import (
	"context"
	"encoding/csv"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/stretchr/testify/require"

	"github.com/stellar/stellar-disbursement-platform-backend/db"
	"github.com/stellar/stellar-disbursement-platform-backend/db/dbtest"
	"github.com/stellar/stellar-disbursement-platform-backend/internal/data"
	"github.com/stellar/stellar-disbursement-platform-backend/internal/sdpcontext"
)

func TestPayoutDiffLocalExport(t *testing.T) {
	out := os.Getenv("PAYOUTDIFF_LOCAL_EXPORT")
	if out == "" {
		t.Skip("Set PAYOUTDIFF_LOCAL_EXPORT to a new absolute directory for the local exercise")
	}
	require.True(t, filepath.IsAbs(out))
	require.NoError(t, os.Mkdir(out, 0700))
	for _, run := range []string{"base", "change", "repair", "canceled", "sample-base", "sample-change", "integration-base", "integration-change"} {
		t.Run(run, func(t *testing.T) {
			dbt := dbtest.Open(t)
			defer dbt.Close()
			ctx := context.Background()
			pool, err := db.OpenDBConnectionPool(dbt.DSN)
			require.NoError(t, err)
			defer pool.Close()
			models, err := data.NewModels(pool)
			require.NoError(t, err)
			handler := &ExportHandler{Models: models, AuthManager: newWalletScopeOwnerMock()}
			router := chi.NewRouter()
			router.Get("/exports/payments", handler.ExportPayments)
			w := data.CreateWalletFixture(t, ctx, pool, "Local test", "https://wallet.invalid", "wallet.invalid", "wallet://")
			a := data.CreateAssetFixture(t, ctx, pool, "DEMO", "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF")
			group := func(name string) *data.Disbursement {
				return data.CreateDisbursementFixture(t, ctx, pool, models.Disbursements, &data.Disbursement{
					Name: name, Status: data.StartedDisbursementStatus, Wallet: w, Asset: a,
				})
			}
			batch, other := group("Scheduled test"), group("Another batch")
			// The five pinned upstream instruction files have no paymentID.
			// Match their receiver IDs and amounts. Use only synthetic contacts.
			simple := strings.Contains(run, "-")
			count := 100
			columns := []string{"id", "paymentID", "amount"}
			if simple {
				count, columns = 1, []string{"id", "amount"}
			}
			var sheet strings.Builder
			instructions := csv.NewWriter(&sheet)
			require.NoError(t, instructions.Write(columns))
			at := time.Date(2026, 12, 16, 12, 0, 0, 0, time.UTC)
			for i := 1; i <= count; i++ {
				label := fmt.Sprintf("row-%03d", i)
				rid := fmt.Sprintf("claim-%03d", i)
				amount := fmt.Sprint(i)
				if simple {
					label, rid, amount = "4ba1", "", ".1"
					if strings.HasPrefix(run, "integration-") {
						label, amount = "1", "0.1"
					}
				}
				rec := data.CreateReceiverFixture(t, ctx, pool, &data.Receiver{
					ExternalID: label, Email: label + "@example.invalid",
					PhoneNumber: fmt.Sprintf("+120255501%02d", i-1),
				})
				rw := data.CreateReceiverWalletFixture(t, ctx, pool, rec.ID, w.ID, data.RegisteredReceiversWalletStatus)
				if strings.HasPrefix(run, "integration-") {
					// Use the public test address from the pinned phone_with_wallet CSV.
					_, err := pool.ExecContext(ctx, "UPDATE receiver_wallets SET stellar_address=$1 WHERE id=$2",
						"GCDYFAJSZPH3RCXL6NWMMOY54CXNUBYFTDCBW7GGG6VPBW3WSDKSB2NU", rw.ID)
					require.NoError(t, err)
				}
				status := data.SuccessPaymentStatus
				if (run == "base" && i == 1) || (run == "change" && i == 50) {
					status = data.PendingPaymentStatus
				}
				// A separate test snapshot, never a PENDING to CANCELED transition.
				if run == "canceled" && i == 50 {
					status = data.CanceledPaymentStatus
				}
				if (run == "base" && i == 100) || ((run == "change" || run == "canceled") && i == 51) {
					status = data.FailedPaymentStatus
				}
				if strings.HasSuffix(run, "-change") {
					status = data.PendingPaymentStatus
				}
				line := []string{label, rid, amount}
				if simple {
					line = []string{label, amount}
				}
				require.NoError(t, instructions.Write(line))
				data.CreatePaymentFixture(t, ctx, pool, models.Payment, &data.Payment{
					ReceiverWallet: rw, Disbursement: batch, Asset: *a, Amount: amount, Status: status,
					ExternalPaymentID: rid, CreatedAt: at.Add(time.Duration(i) * time.Second),
				})
				if i == 1 && !simple {
					data.CreatePaymentFixture(t, ctx, pool, models.Payment, &data.Payment{
						ReceiverWallet: rw, Disbursement: other, Asset: *a, Amount: "88",
						Status: data.FailedPaymentStatus, ExternalPaymentID: "unrelated", CreatedAt: at,
					})
					data.CreatePaymentFixture(t, ctx, pool, models.Payment, &data.Payment{
						ReceiverWallet: rw, Type: data.PaymentTypeDirect, Asset: *a, Amount: "35",
						Status: data.SuccessPaymentStatus, ExternalPaymentID: "direct", CreatedAt: at.Add(-time.Second),
					})
				}
			}
			instructions.Flush()
			require.NoError(t, instructions.Error())
			if run == "base" {
				require.NoError(t, os.WriteFile(filepath.Join(out, "instructions.csv"), []byte(sheet.String()), 0600))
			}
			if run == "sample-base" {
				require.NoError(t, os.WriteFile(filepath.Join(out, "sample-instructions.csv"), []byte(sheet.String()), 0600))
			}
			export := func(name, filter string, want int) {
				req := httptest.NewRequest(http.MethodGet, "/exports/payments?sort=created_at&"+filter, nil)
				req = req.WithContext(sdpcontext.SetUserIDInContext(req.Context(), "payments-test-owner"))
				resp := httptest.NewRecorder()
				router.ServeHTTP(resp, req)
				require.Equal(t, http.StatusOK, resp.Code)
				require.Equal(t, "text/csv", resp.Header().Get("Content-Type"))
				rows, err := csv.NewReader(strings.NewReader(resp.Body.String())).ReadAll()
				require.NoError(t, err)
				require.Len(t, rows, want+1)
				require.Len(t, rows[0], 20)
				require.NoError(t, os.WriteFile(filepath.Join(out, name+".csv"), resp.Body.Bytes(), 0600))
				t.Logf("%s: %d rows × %d columns", name, want, len(rows[0]))
			}
			if simple {
				export(run, "direction=asc", 1)
			} else if run == "base" {
				export("base", "direction=asc", 102)
				export("reordered", "direction=desc", 102)
			} else {
				export(run, "direction=desc", 102)
			}
			if run == "change" {
				export("filtered", "status=success", 99)
			}
		})
	}
}
