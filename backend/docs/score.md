# Credit Score

> 🙌 Important Note
>
> Please use only **Staging Credentials** on each API Reference page to test the APIs directly from our Documentation.

## Introduction

This API allows applications to retrieve credit scores from the Equifax Credit Bureau using a customer's mobile number and name.

## Request Specification

### Request Body Parameters

| Parameter | Data Type | Required | Description                                                       |
| --------- | --------- | -------- | ----------------------------------------------------------------- |
| `mobile`  | String    | Yes      | Customer's 10-digit mobile number. Must start with 6, 7, 8, or 9. |
| `name`    | String    | Yes      | Customer's full name as registered with credit bureau.            |

### Example Request

```json
{
    "mobile": "9999999999",
    "name": "John Doe"
}
```

## Response Specification

### Success Response Structure

| Key                             | Data Type | Description                                                                                                  |
| ------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------ |
| `decentroTxnId`                 | String    | Unique transaction identifier for the API call. Used for debugging and tracking.                             |
| `status`                        | String    | Overall status of the API call. Possible values: "SUCCESS", "FAILURE".                                       |
| `responseCode`                  | String    | Specific code indicating the result of the operation. Format: "S" prefix for success, "E" prefix for errors. |
| `message`                       | String    | Human-readable description of the API call result.                                                           |
| `data`                          | Object    | Contains the credit score information when available. Only present in successful score retrievals.           |
| `data.scoreDetails`             | Array     | List of credit score objects. May contain multiple score types.                                              |
| `scoreDetails[].type`           | String    | Code identifying the scoring model used (e.g., "ERS").                                                       |
| `scoreDetails[].version`        | String    | Version of the scoring model (e.g., "4.0").                                                                  |
| `scoreDetails[].name`           | String    | Display name of the scoring model (e.g., "ERS4.0").                                                          |
| `scoreDetails[].value`          | String    | The actual credit score value.                                                                               |
| `scoringElements`               | Array     | Factors that influenced the credit score.                                                                    |
| `scoringElements[].type`        | String    | Type of scoring element (e.g., "RES" for reason).                                                            |
| `scoringElements[].seq`         | String    | Sequence number indicating importance of the factor.                                                         |
| `scoringElements[].code`        | String    | Code identifying the specific factor.                                                                        |
| `scoringElements[].description` | String    | Human-readable description of the factor.                                                                    |
| `responseKey`                   | String    | Standardized key for the response type. Useful for programmatic handling.                                    |

### Response Scenarios

#### 1. Successful Credit Score Retrieval

| HTTP Status    | 200 OK                                                                   |
| -------------- | ------------------------------------------------------------------------ |
| `status`       | "SUCCESS"                                                                |
| `responseCode` | "S00000"                                                                 |
| `message`      | "Credit score fetched successfully."                                     |
| `responseKey`  | "success\_credit\_score"                                                 |
| Description    | The API successfully retrieved the customer's credit score from Equifax. |

```json
{
    "decentroTxnId": "1C03B0450BEA436B8A273F0CEB39D104",
    "status": "SUCCESS",
    "responseCode": "S00000",
    "message": "Credit score fetched successfully.",
    "data": {
        "scoreDetails": [
            {
                "type": "ERS",
                "version": "4.0",
                "name": "ERS4.0",
                "value": "816",
                "scoringElements": [
                    {
                        "type": "RES",
                        "seq": "1",
                        "code": "703",
                        "description": "Total Utilization"
                    },
                    {
                        "type": "RES",
                        "seq": "2",
                        "code": "706",
                        "description": "Number of Inquiries"
                    },
                    {
                        "type": "RES",
                        "seq": "3",
                        "code": "704",
                        "description": "Credit Card Utilization"
                    }
                ]
            }
        ]
    },
    "responseKey": "success_credit_score"
}
```

#### 2. Customer Not Found

| HTTP Status    | 200 OK                                                                                                                                                                   |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `status`       | "SUCCESS"                                                                                                                                                                |
| `responseCode` | "E00058"                                                                                                                                                                 |
| `message`      | "Credit score not found."                                                                                                                                                |
| `responseKey`  | "error\_credits\_score\_not\_found"                                                                                                                                      |
| Description    | The API call was successful, but no credit records were found for the provided customer details. This indicates the customer may not have a credit history with Equifax. |

```json
{
    "decentroTxnId": "E5AC0C5E6D6D42EA9E28B43D08A512C8",
    "status": "SUCCESS",
    "responseCode": "E00058",
    "message": "Credit score not found.",
    "responseKey": "error_credits_score_not_found"
}
```

#### 3. Invalid Mobile Number

| HTTP Status    | 400 Bad Request                                                                                                                              |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `status`       | "FAILURE"                                                                                                                                    |
| `responseCode` | "E00009"                                                                                                                                     |
| `message`      | "Mobile is not valid. Please provide a valid mobile containing 10 digits starting with 6, 7, 8 or 9."                                        |
| `responseKey`  | "error\_invalid\_mobile"                                                                                                                     |
| Description    | The provided mobile number does not meet validation requirements. The request was rejected before attempting to retrieve credit information. |

```json
{
    "decentroTxnId": "87EA90D3D33F4F27B1368EA604855638",
    "status": "FAILURE",
    "responseCode": "E00009",
    "message": "Mobile is not valid. Please provide a valid mobile containing 10 digits starting with 6, 7, 8 or 9.",
    "responseKey": "error_invalid_mobile"
}
```

## Response Code Reference

| Response Key                    | HTTP Status | Message                                                                                             |
| ------------------------------- | ----------- | --------------------------------------------------------------------------------------------------- |
| `success_credit_score`          | 200         | Credit score fetched successfully.                                                                  |
| `error_credits_score_not_found` | 200         | Credit score not found.                                                                             |
| `error_invalid_mobile`          | 400         | Mobile is not valid. Please provide a valid mobile containing 10 digits starting with 6, 7, 8 or 9. |

## Implementation Guidelines

### Error Handling

* Always check the `status` and `responseCode` fields to determine the result of the API call
* Note that an HTTP 200 response may still contain error information (e.g., customer not found)
* Implement appropriate retry logic for temporary failures

### Data Processing

* Credit score values should be treated as strings in processing logic
* The `scoringElements` array is ordered by importance (seq field)
* The top three scoring elements represent the most significant factors affecting the credit score

### Security Considerations

* Implement proper authentication before making API calls
* Always transmit customer information over secure channels
* Obtain appropriate consent before retrieving credit information

# OpenAPI definition

```json
{
  "openapi": "3.1.0",
  "info": {
    "title": "Decentro Staging",
    "version": "1.0"
  },
  "servers": [
    {
      "url": "https://in.staging.decentro.tech"
    }
  ],
  "security": [
    {}
  ],
  "paths": {
    "/v2/bytes/credit-score": {
      "post": {
        "summary": "Credit Score",
        "description": "",
        "operationId": "bytes_credit-score",
        "parameters": [
          {
            "name": "client_id",
            "in": "header",
            "description": "ID/identifier that is provided by Decentro to a specific client and environment. Please note, this may change based on the environment you are on.",
            "required": true,
            "schema": {
              "type": "string"
            }
          },
          {
            "name": "client_secret",
            "in": "header",
            "description": "The confidential credential provided by Decentro that is associated with the client_id",
            "required": true,
            "schema": {
              "type": "string"
            }
          }
        ],
        "requestBody": {
          "content": {
            "application/json": {
              "schema": {
                "type": "object",
                "required": [
                  "name",
                  "mobile"
                ],
                "properties": {
                  "name": {
                    "type": "string",
                    "description": "The name of the individual whose credit score needs to be fetched."
                  },
                  "mobile": {
                    "type": "string",
                    "description": "The mobile number of the individual whose Credit Score needs to be retrieved."
                  }
                }
              },
              "examples": {
                "Success": {
                  "value": {
                    "mobile": "9999999999",
                    "name": "John Doe"
                  }
                }
              }
            }
          }
        },
        "responses": {
          "200": {
            "description": "200",
            "content": {
              "application/json": {
                "examples": {
                  "Success": {
                    "value": "{\n    \"decentroTxnId\": \"1C03B0450BEA436B8A273F0CEB39D104\",\n    \"status\": \"SUCCESS\",\n    \"responseCode\": \"S00000\",\n    \"message\": \"Credit score fetched successfully.\",\n    \"data\": {\n        \"scoreDetails\": [\n            {\n                \"type\": \"ERS\",\n                \"version\": \"4.0\",\n                \"name\": \"ERS4.0\",\n                \"value\": \"816\",\n                \"scoringElements\": [\n                    {\n                        \"type\": \"RES\",\n                        \"seq\": \"1\",\n                        \"code\": \"703\",\n                        \"description\": \"Total Utilization\"\n                    },\n                    {\n                        \"type\": \"RES\",\n                        \"seq\": \"2\",\n                        \"code\": \"706\",\n                        \"description\": \"Number of Inquiries\"\n                    },\n                    {\n                        \"type\": \"RES\",\n                        \"seq\": \"3\",\n                        \"code\": \"704\",\n                        \"description\": \"Credit Card Utilization\"\n                    }\n                ]\n            }\n        ]\n    },\n    \"responseKey\": \"success_credit_score\"\n}"
                  },
                  "Success: Consumer Not Found": {
                    "value": "{\n    \"decentroTxnId\": \"E5AC0C5E6D6D42EA9E28B43D08A512C8\",\n    \"status\": \"SUCCESS\",\n    \"responseCode\": \"E00058\",\n    \"message\": \"Credit score not found.\",\n    \"responseKey\": \"error_credits_score_not_found\"\n}"
                  }
                },
                "schema": {
                  "oneOf": [
                    {
                      "title": "Success",
                      "type": "object",
                      "properties": {
                        "decentroTxnId": {
                          "type": "string",
                          "example": "1C03B0450BEA436B8A273F0CEB39D104"
                        },
                        "status": {
                          "type": "string",
                          "example": "SUCCESS"
                        },
                        "responseCode": {
                          "type": "string",
                          "example": "S00000"
                        },
                        "message": {
                          "type": "string",
                          "example": "Credit score fetched successfully."
                        },
                        "data": {
                          "type": "object",
                          "properties": {
                            "scoreDetails": {
                              "type": "array",
                              "items": {
                                "type": "object",
                                "properties": {
                                  "type": {
                                    "type": "string",
                                    "example": "ERS"
                                  },
                                  "version": {
                                    "type": "string",
                                    "example": "4.0"
                                  },
                                  "name": {
                                    "type": "string",
                                    "example": "ERS4.0"
                                  },
                                  "value": {
                                    "type": "string",
                                    "example": "816"
                                  },
                                  "scoringElements": {
                                    "type": "array",
                                    "items": {
                                      "type": "object",
                                      "properties": {
                                        "type": {
                                          "type": "string",
                                          "example": "RES"
                                        },
                                        "seq": {
                                          "type": "string",
                                          "example": "1"
                                        },
                                        "code": {
                                          "type": "string",
                                          "example": "703"
                                        },
                                        "description": {
                                          "type": "string",
                                          "example": "Total Utilization"
                                        }
                                      }
                                    }
                                  }
                                }
                              }
                            }
                          }
                        },
                        "responseKey": {
                          "type": "string",
                          "example": "success_credit_score"
                        }
                      }
                    },
                    {
                      "title": "Success: Consumer Not Found",
                      "type": "object",
                      "properties": {
                        "decentroTxnId": {
                          "type": "string",
                          "example": "E5AC0C5E6D6D42EA9E28B43D08A512C8"
                        },
                        "status": {
                          "type": "string",
                          "example": "SUCCESS"
                        },
                        "responseCode": {
                          "type": "string",
                          "example": "E00058"
                        },
                        "message": {
                          "type": "string",
                          "example": "Credit score not found."
                        },
                        "responseKey": {
                          "type": "string",
                          "example": "error_credits_score_not_found"
                        }
                      }
                    }
                  ]
                }
              }
            }
          },
          "400": {
            "description": "400",
            "content": {
              "application/json": {
                "examples": {
                  "Failure: Invalid Mobile Number": {
                    "value": "{\n    \"decentroTxnId\": \"87EA90D3D33F4F27B1368EA604855638\",\n    \"status\": \"FAILURE\",\n    \"responseCode\": \"E00009\",\n    \"message\": \"Mobile is not valid. Please provide a valid mobile containing 10 digits starting with 6, 7, 8 or 9.\",\n    \"responseKey\": \"error_invalid_mobile\"\n}"
                  }
                },
                "schema": {
                  "type": "object",
                  "properties": {
                    "decentroTxnId": {
                      "type": "string",
                      "example": "87EA90D3D33F4F27B1368EA604855638"
                    },
                    "status": {
                      "type": "string",
                      "example": "FAILURE"
                    },
                    "responseCode": {
                      "type": "string",
                      "example": "E00009"
                    },
                    "message": {
                      "type": "string",
                      "example": "Mobile is not valid. Please provide a valid mobile containing 10 digits starting with 6, 7, 8 or 9."
                    },
                    "responseKey": {
                      "type": "string",
                      "example": "error_invalid_mobile"
                    }
                  }
                }
              }
            }
          }
        },
        "deprecated": false
      }
    }
  },
  "x-readme": {
    "headers": [],
    "explorer-enabled": true,
    "proxy-enabled": true
  },
  "x-readme-fauxas": true,
  "_id": "627cbd56949a61004bbb9c80:67d935ed27388c00663dd213"
}
```




















Calendar cells show compact EMI cards (customer name, amount, status badge) — all visible, no truncation to chips

Clicking any day opens a right-side panel with full EMI cards for that day, each with a "Collect" button

Collect modal opens from the panel

Clean layout: calendar on left, panel slides in on right