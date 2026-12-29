> ## Documentation Index
> Fetch the complete documentation index at: https://developer.sandbox.co.in/llms.txt
> Use this file to discover all available pages before exploring further.

# Fetch Document

> Pass the session id and the document type to fetch the document.

<Card title="Run in Postman" icon="https://mintcdn.com/sandboxfinancialtechnologiesprivatelimited/gviqebbpT5NUt_6i/static/svg/Postman.svg?fit=max&auto=format&n=gviqebbpT5NUt_6i&q=85&s=da47f2b7e10d87befec951aed9468de3" horizontal href="https://www.postman.com/in-co-sandbox/sandbox-api/request/bhuf4n1/fetch-document" arrow="true" width="2030" height="2031" data-path="static/svg/Postman.svg" />

<Info>
  A document can only be fetched if the user has provided consent for it.
</Info>

<Card title="Sample Responses" icon="file-code" href="/api-reference/kyc/digilocker/sample-responses">
  See sample XML responses returned by DigiLocker for Aadhaar, PAN and Driving License.
</Card>


## OpenAPI

````yaml api-reference/kyc/openapi.json GET /kyc/digilocker/sessions/{session_id}/documents/{doc_type}
openapi: 3.1.0
info:
  title: in-co-sandbox-kyc
  description: ''
  version: 1.0.0
servers:
  - url: https://test-api.sandbox.co.in
    description: test
  - url: https://api.sandbox.co.in
    description: prod
security: []
tags:
  - name: kyc
  - name: digilocker-sdk
  - name: digilocker
  - name: aadhaar
  - name: bank
  - name: pan
  - name: mca
  - name: entitylocker
  - name: entitylocker-sdk
paths:
  /kyc/digilocker/sessions/{session_id}/documents/{doc_type}:
    get:
      tags:
        - kyc
        - digilocker
      summary: Fetch document
      operationId: getDocument
      parameters:
        - name: session_id
          in: path
          description: >-
            Session identifier generated during DigiLocker [Initiate Session
            API](https://developer.sandbox.co.in/api-reference/kyc/digilocker/endpoints/initiate_session)
            .
          required: true
          example: '{{session_id}}'
          schema:
            type: string
        - name: doc_type
          in: path
          description: >-
            Document type identifying which DigiLocker document to retrieve.
            Must match one of the consented doc_types values.
          required: true
          example: aadhaar
          schema:
            type: string
            enum:
              - aadhaar
              - pan
              - driving_license
        - name: Authorization
          in: header
          description: >-
            JWT access token. For token-generation steps, refer to the
            [Quickstart
            Guide](https://developer.sandbox.co.in/guides/get-started/quickstart).
          required: true
          example: '{{access_token}}'
          schema:
            type: string
        - name: x-api-key
          in: header
          description: API key used to identify and authenticate the client.
          required: true
          example: '{{api_key}}'
          schema:
            type: string
        - name: x-api-version
          in: header
          description: Specifies the API version for the request.
          required: false
          example: 1.0.0
          schema:
            type: string
      responses:
        '200':
          description: ''
          content:
            application/json:
              schema:
                type: object
                properties:
                  code:
                    type: integer
                  timestamp:
                    type: integer
                  data:
                    type: object
                    properties:
                      files:
                        type: array
                        items:
                          type: object
                          properties:
                            '@entity':
                              type: string
                              const: org.quicko.drive.file
                            url:
                              type: string
                            size:
                              type: integer
                            metadata:
                              type: object
                              properties:
                                ContentType:
                                  type: string
                                issuer_id:
                                  type: string
                                issuer:
                                  type: string
                                LastModified:
                                  type: string
                                description:
                                  type: string
                              required:
                                - ContentType
                                - issuer_id
                                - issuer
                                - LastModified
                                - description
                    required:
                      - files
                  transaction_id:
                    type: string
                required:
                  - code
                  - timestamp
                  - data
                  - transaction_id
              examples:
                200 - OK:
                  summary: 200 - OK
                  value:
                    code: 200
                    timestamp: 1751975529441
                    data:
                      files:
                        - '@entity': org.quicko.drive.file
                          url: >-
                            https://in-co-sandbox-kyc-digilocker-dev.s3.ap-south-1.amazonaws.com/non-persistent/e385432b-575c-4b6f-8928-79136dbc0d4f/4b4bf7aa-f4da-47a8-9b32-895edfc03630/in.gov.uidai-ADHAR-0d5fe4d692c73e23c59a694eaaabc75a.xml?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Content-Sha256=UNSIGNED-PAYLOAD&X-Amz-Credential=%2F20250708%2Fap-south-1%2Fs3%2Faws4_request&X-Amz-Date=20250708T115214Z&X-Amz-Expires=3600&X-Amz-Signature=8cc4b0e8eb3794601c7fdb7e85f3a6bb3a8e1842403c8aeae5c05b7af03bdadb&X-Amz-SignedHeaders=host&x-amz-checksum-mode=ENABLED&x-id=GetObject
                          size: 16598
                          metadata:
                            ContentType: application/xml
                            issuer_id: in.gov.uidai
                            issuer: Unique Identification Authority of India (UIDAI)
                            LastModified: 09/05/2025
                            description: Aadhaar Card
                    transaction_id: a4d43b74-0f9c-480c-9300-f011100b674b
          headers: {}
        '400':
          description: >-
            The `doc_type` is not valid, or the user did not give consent for
            this document.
          content:
            application/json:
              schema:
                type: object
                properties:
                  code:
                    type: integer
                    const: 400
                    description: The HTTP status code.
                  timestamp:
                    type: integer
                    description: >-
                      The time of the response. The unit is milliseconds from
                      the Unix epoch.
                  message:
                    type: string
                    description: The error message.
                  transaction_id:
                    type: string
                    description: The unique identifier of the request.
                required:
                  - code
                  - timestamp
                  - message
                  - transaction_id
              examples:
                Invalid document type:
                  summary: Invalid document type
                  value:
                    code: 400
                    timestamp: 1782806266274
                    message: Invalid document type
                    transaction_id: f5a6b7c8-1111-4a5b-8c6d-7e8f9a0b1c2d
                Consent for aadhaar not provided:
                  summary: Consent for aadhaar not provided
                  value:
                    code: 400
                    timestamp: 1782806266274
                    message: Consent for aadhaar not provided
                    transaction_id: f5a6b7c8-1111-4a5b-8c6d-7e8f9a0b1c2d
          headers: {}
        '404':
          description: >-
            DigiLocker cannot provide the document. DigiLocker has no record of
            the document, or the issuer did not provide it.
          content:
            application/json:
              schema:
                type: object
                properties:
                  code:
                    type: integer
                    const: 404
                    description: The HTTP status code.
                  timestamp:
                    type: integer
                    description: >-
                      The time of the response. The unit is milliseconds from
                      the Unix epoch.
                  message:
                    type: string
                    description: The error message.
                  transaction_id:
                    type: string
                    description: The unique identifier of the request.
                required:
                  - code
                  - timestamp
                  - message
                  - transaction_id
              examples:
                Doctype not found:
                  summary: Doctype not found
                  value:
                    code: 404
                    timestamp: 1782806266274
                    message: Doctype not found
                    transaction_id: f5a6b7c8-5555-4a5b-8c6d-7e8f9a0b1c2d
          headers: {}
        '429':
          description: >-
            There were too many requests to DigiLocker. Wait, then send the
            request again.
          content:
            application/json:
              schema:
                type: object
                properties:
                  code:
                    type: integer
                    const: 429
                    description: The HTTP status code.
                  timestamp:
                    type: integer
                    description: >-
                      The time of the response. The unit is milliseconds from
                      the Unix epoch.
                  message:
                    type: string
                    description: The error message.
                  transaction_id:
                    type: string
                    description: The unique identifier of the request.
                required:
                  - code
                  - timestamp
                  - message
                  - transaction_id
              examples:
                Too Many Requests:
                  summary: Too Many Requests
                  value:
                    code: 429
                    timestamp: 1782806266274
                    message: Too Many Requests
                    transaction_id: f5a6b7c8-6666-4a5b-8c6d-7e8f9a0b1c2d
          headers: {}
        '500':
          description: The request failed.
          content:
            application/json:
              schema:
                type: object
                properties:
                  code:
                    type: integer
                    const: 500
                    description: The HTTP status code.
                  timestamp:
                    type: integer
                    description: >-
                      The time of the response. The unit is milliseconds from
                      the Unix epoch.
                  message:
                    type: string
                    description: The error message.
                  transaction_id:
                    type: string
                    description: The unique identifier of the request.
                required:
                  - code
                  - timestamp
                  - message
                  - transaction_id
              examples:
                Failed to get document:
                  summary: Failed to get document
                  value:
                    code: 500
                    timestamp: 1782806266274
                    message: Failed to get document
                    transaction_id: f5a6b7c8-7777-4a5b-8c6d-7e8f9a0b1c2d
                Failed to expire session:
                  summary: Failed to expire session
                  value:
                    code: 500
                    timestamp: 1782806266274
                    message: Failed to expire session
                    transaction_id: f5a6b7c8-7777-4a5b-8c6d-7e8f9a0b1c2d
                Internal Server Error:
                  summary: Internal Server Error
                  value:
                    code: 500
                    timestamp: 1782806266274
                    message: Internal Server Error
                    transaction_id: f5a6b7c8-7777-4a5b-8c6d-7e8f9a0b1c2d
          headers: {}
        '503':
          description: DigiLocker is not available. Send the request again later.
          content:
            application/json:
              schema:
                type: object
                properties:
                  code:
                    type: integer
                    const: 503
                    description: The HTTP status code.
                  timestamp:
                    type: integer
                    description: >-
                      The time of the response. The unit is milliseconds from
                      the Unix epoch.
                  message:
                    type: string
                    description: The error message.
                  transaction_id:
                    type: string
                    description: The unique identifier of the request.
                required:
                  - code
                  - timestamp
                  - message
                  - transaction_id
              examples:
                Source Unavailable:
                  summary: Source Unavailable
                  value:
                    code: 503
                    timestamp: 1000000000000
                    message: Source Unavailable
                    transaction_id: 6c05f692-c32f-4de0-92b4-56684bdf16f0
          headers: {}
        '521':
          description: The server cannot find a session with this `session_id`.
          content:
            application/json:
              schema:
                type: object
                properties:
                  code:
                    type: integer
                    const: 521
                    description: The HTTP status code.
                  timestamp:
                    type: integer
                    description: >-
                      The time of the response. The unit is milliseconds from
                      the Unix epoch.
                  message:
                    type: string
                    description: The error message.
                  transaction_id:
                    type: string
                    description: The unique identifier of the request.
                required:
                  - code
                  - timestamp
                  - message
                  - transaction_id
              examples:
                Data not found:
                  summary: Data not found
                  value:
                    code: 521
                    timestamp: 1782806266274
                    message: 'Data not found for: 196c64a5-8cfb-45dd-a51c-0c8534774d07'
                    transaction_id: a599615c-c732-4538-9840-4bb5cd3c19d2
          headers: {}
        '523':
          description: >-
            The session cannot be used. Either the session did not complete the
            DigiLocker consent flow, or the DigiLocker access token is no longer
            valid.
          content:
            application/json:
              schema:
                type: object
                properties:
                  code:
                    type: integer
                    const: 523
                    description: The HTTP status code.
                  timestamp:
                    type: integer
                    description: >-
                      The time of the response. The unit is milliseconds from
                      the Unix epoch.
                  message:
                    type: string
                    description: The error message.
                  transaction_id:
                    type: string
                    description: The unique identifier of the request.
                required:
                  - code
                  - timestamp
                  - message
                  - transaction_id
              examples:
                'Invalid session status: created':
                  summary: 'Invalid session status: created'
                  value:
                    code: 523
                    timestamp: 1782806266274
                    message: 'Invalid session status: created'
                    transaction_id: f5a6b7c8-8888-4a5b-8c6d-7e8f9a0b1c2d
                Session expired:
                  summary: Session expired
                  value:
                    code: 523
                    timestamp: 1782806266274
                    message: Session expired
                    transaction_id: f5a6b7c8-8888-4a5b-8c6d-7e8f9a0b1c2d
          headers: {}
      deprecated: false
      security: []

````

This documentation is built and hosted on [Mintlify](https://mintlify.com), a developer documentation platform.