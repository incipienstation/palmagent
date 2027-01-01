package owner

import (
	"context"
	"log"
	"palmagent/task-watch/internal/notify"
)

// Only the leased project coordinator can configure delivery. Neither the
// subscriber keys nor the VAPID private key leave this process for a send.
func (o *Owner) push(c object) any {
	require(o.assistant == nil, "Push belongs to the project owner")
	if path := str(c["keyPath"]); path != "" {
		require(o.sender == nil && str(c["subject"]) != "", "Unexpected push configuration")
		sender, err := notify.New(path, str(c["subject"]), func(ctx context.Context, d notify.Delivery) {
			// A late 410 must not delete a replacement subscription.
			if _, err := o.db.ExecContext(ctx, "DELETE FROM push_subs WHERE endpoint=? AND created_at=? AND subscription_json=?", d.Endpoint, d.Created, d.Subscription); err != nil && ctx.Err() == nil {
				log.Print("push subscription cleanup failed")
			}
		})
		check(err)
		o.sender = sender
		return sender.Public()
	}
	require(o.sender != nil, "Push disabled")
	endpoint := str(c["endpoint"])
	payload := []byte(encode(c["payload"]))
	for _, r := range o.rows("SELECT endpoint,created_at,subscription_json FROM push_subs WHERE ?1='' OR endpoint=?1", endpoint) {
		if !o.sender.Enqueue(notify.Delivery{Endpoint: str(r["endpoint"]), Created: num(r["created_at"]), Subscription: str(r["subscription_json"]), Payload: payload}) {
			log.Print("push delivery backlog full")
			return false
		}
	}
	return true
}
