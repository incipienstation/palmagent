// Package login handles credentials on the private application boundary.
package login

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"

	"github.com/go-webauthn/webauthn/protocol"
	"github.com/go-webauthn/webauthn/webauthn"
)

var invalid = errors.New("credential verification failed")
var encoding = base64.RawURLEncoding

type account struct{ Name string }

// Never change this identifier. Existing discoverable keys return this handle.
func (account) WebAuthnID() []byte {
	return []byte{161, 133, 121, 187, 209, 33, 68, 243, 159, 173, 110, 138, 162, 49, 88, 53}
}
func (a account) WebAuthnName() string                     { return a.Name }
func (a account) WebAuthnDisplayName() string              { return a.Name }
func (account) WebAuthnCredentials() []webauthn.Credential { return nil }

type stored struct {
	CredentialID, PublicKey string
	Counter                 uint32
	Transports              []protocol.AuthenticatorTransport
}
type request struct {
	Ceremony, RPName, RPID, Origin, Name, Challenge string
	Existing                                        []stored
	Credential                                      stored
	Response                                        json.RawMessage
}

func Passkey(raw []byte) (any, error) {
	var r request
	if json.Unmarshal(raw, &r) != nil || r.Origin == "" || r.RPID == "" {
		return nil, invalid
	}
	cfg := &webauthn.Config{RPID: r.RPID, RPDisplayName: r.RPName, RPOrigins: []string{r.Origin},
		AuthenticatorSelection: protocol.AuthenticatorSelection{UserVerification: protocol.VerificationRequired, ResidentKey: protocol.ResidentKeyRequirementRequired}}
	api, err := webauthn.New(cfg)
	if err != nil {
		return nil, invalid
	}
	user := account{r.Name}
	switch r.Ceremony {
	case "register":
		exclude := make([]protocol.CredentialDescriptor, 0, len(r.Existing))
		for _, c := range r.Existing {
			id, err := encoding.DecodeString(c.CredentialID)
			if err != nil {
				return nil, invalid
			}
			exclude = append(exclude, protocol.CredentialDescriptor{Type: protocol.PublicKeyCredentialType, CredentialID: id, Transport: c.Transports})
		}
		options, _, err := api.BeginRegistration(user, webauthn.WithExclusions(exclude), webauthn.WithResidentKeyRequirement(protocol.ResidentKeyRequirementRequired), webauthn.WithConveyancePreference(protocol.PreferNoAttestation))
		if err != nil {
			return nil, invalid
		}
		return options.Response, nil
	case "login":
		options, _, err := api.BeginDiscoverableLogin(webauthn.WithUserVerification(protocol.VerificationRequired))
		if err != nil {
			return nil, invalid
		}
		return options.Response, nil
	case "attest":
		parsed, err := protocol.ParseCredentialCreationResponseBytes(r.Response)
		if err != nil {
			return nil, invalid
		}
		session := webauthn.SessionData{Challenge: r.Challenge, UserID: user.WebAuthnID(), UserVerification: protocol.VerificationRequired, CredParams: webauthn.CredentialParametersDefault()}
		credential, err := api.CreateCredential(user, session, parsed)
		if err != nil || !bytes.Equal(parsed.RawID, credential.ID) {
			return nil, invalid
		}
		return map[string]any{"credentialId": encoding.EncodeToString(credential.ID), "publicKey": encoding.EncodeToString(credential.PublicKey), "counter": credential.Authenticator.SignCount, "transports": credential.Transport}, nil
	case "assert":
		parsed, err := protocol.ParseCredentialRequestResponseBytes(r.Response)
		if err != nil || r.Challenge == "" || encoding.EncodeToString(parsed.RawID) != r.Credential.CredentialID {
			return nil, invalid
		}
		key, err := encoding.DecodeString(r.Credential.PublicKey)
		if err != nil {
			return nil, invalid
		}
		if handle := parsed.Response.UserHandle; len(handle) != 0 && !bytes.Equal(handle, user.WebAuthnID()) {
			return nil, invalid
		}
		// Existing COSE rows predate storage of backup eligibility flags. Verify the
		// signed assertion without inventing a credential record for missing flags.
		if err := parsed.Verify(r.Challenge, cfg.RPID, "", cfg.RPOrigins, nil, nil, cfg.RPTopOriginVerificationMode, false, true, true, key, cfg.Signature); err != nil {
			return nil, invalid
		}
		auth := parsed.Response.AuthenticatorData
		if auth.Flags.HasBackupState() && !auth.Flags.HasBackupEligible() || auth.Counter <= r.Credential.Counter && (r.Credential.Counter != 0 || auth.Counter != 0) {
			return nil, invalid
		}
		return auth.Counter, nil
	}
	return nil, invalid
}
