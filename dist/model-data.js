globalThis.churnModel = {
  "features": [
    {
      "key": "tenure_months",
      "label": "Months as a customer",
      "kind": "months",
      "min": 1,
      "max": 72
    },
    {
      "key": "monthly_fee",
      "label": "Monthly bill",
      "kind": "charge",
      "min": 249,
      "max": 1049
    },
    {
      "key": "days_since_activity",
      "label": "Days since last activity",
      "kind": "count",
      "min": 0,
      "max": 77
    },
    {
      "key": "usage_trend",
      "label": "Recent usage",
      "kind": "choice",
      "options": [
        "Same or increased",
        "Down by less than half",
        "Down by half or more",
        "Stopped using"
      ]
    },
    {
      "key": "support_tickets",
      "label": "Recent support requests",
      "kind": "count",
      "min": 0,
      "max": 5
    },
    {
      "key": "payment_status",
      "label": "Payment status",
      "kind": "choice",
      "options": [
        "Up to date",
        "Paid late",
        "Overdue"
      ]
    }
  ],
  "intercept": 0,
  "learningRate": 1,
  "threshold": 0.15,
  "lowRiskCutoff": 0.06,
  "counts": {
    "total": 50000,
    "train": 40000,
    "test": 10000
  },
  "trainingChurnRate": 0.037025,
  "trees": [
    [
      {
        "value": -3.9125454177432024,
        "feature": 2,
        "threshold": 45.5,
        "left": 1,
        "right": 32
      },
      {
        "value": -4.029880173223809,
        "feature": 2,
        "threshold": 20.5,
        "left": 2,
        "right": 17
      },
      {
        "value": -4.141507277865551,
        "feature": 2,
        "threshold": 9.5,
        "left": 3,
        "right": 10
      },
      {
        "value": -4.314301290419088,
        "feature": 5,
        "threshold": 1.5,
        "left": 4,
        "right": 7
      },
      {
        "value": -4.372244905864888,
        "feature": 4,
        "threshold": 2.5,
        "left": 5,
        "right": 6
      },
      {
        "value": -4.546659012495386
      },
      {
        "value": -3.6440272555074076
      },
      {
        "value": -2.962552073506491,
        "feature": 4,
        "threshold": 2.5,
        "left": 8,
        "right": 9
      },
      {
        "value": -3.163710954988541
      },
      {
        "value": -2.1796417067783525
      },
      {
        "value": -3.3557342304075135,
        "feature": 4,
        "threshold": 3.5,
        "left": 11,
        "right": 14
      },
      {
        "value": -3.4977116970176407,
        "feature": 5,
        "threshold": 0.5,
        "left": 12,
        "right": 13
      },
      {
        "value": -3.6326463209987083
      },
      {
        "value": -2.6711310444543734
      },
      {
        "value": -2.439672330240807,
        "feature": 5,
        "threshold": 0.5,
        "left": 15,
        "right": 16
      },
      {
        "value": -2.566359794930899
      },
      {
        "value": -1.599128542775239
      },
      {
        "value": -2.363873176027555,
        "feature": 5,
        "threshold": 0.5,
        "left": 18,
        "right": 25
      },
      {
        "value": -2.535041110223705,
        "feature": 4,
        "threshold": 3.5,
        "left": 19,
        "right": 22
      },
      {
        "value": -2.7049782042934924,
        "feature": 2,
        "threshold": 29.5,
        "left": 20,
        "right": 21
      },
      {
        "value": -2.9601440526493867
      },
      {
        "value": -1.9331873311273453
      },
      {
        "value": -1.4417182290220276,
        "feature": 2,
        "threshold": 33.5,
        "left": 23,
        "right": 24
      },
      {
        "value": -1.6417857462996195
      },
      {
        "value": -0.6268977950187447
      },
      {
        "value": -1.3722466522208094,
        "feature": 2,
        "threshold": 30.5,
        "left": 26,
        "right": 29
      },
      {
        "value": -1.6558719549079348,
        "feature": 0,
        "threshold": 20.5,
        "left": 27,
        "right": 28
      },
      {
        "value": -0.9592567677575984
      },
      {
        "value": -1.8980286628220995
      },
      {
        "value": -0.30203384341472267,
        "feature": 1,
        "threshold": 636.5,
        "left": 30,
        "right": 31
      },
      {
        "value": -0.6039160468320027
      },
      {
        "value": 0.653926467406664
      },
      {
        "value": -0.33720494173343657,
        "feature": 4,
        "threshold": 2.5,
        "left": 33,
        "right": 48
      },
      {
        "value": -0.5787275757332607,
        "feature": 2,
        "threshold": 65.5,
        "left": 34,
        "right": 41
      },
      {
        "value": -0.8692842413778796,
        "feature": 5,
        "threshold": 0.5,
        "left": 35,
        "right": 38
      },
      {
        "value": -1.0202632226131687,
        "feature": 1,
        "threshold": 1011.5,
        "left": 36,
        "right": 37
      },
      {
        "value": -1.1011829841712106
      },
      {
        "value": -0.04546237407675729
      },
      {
        "value": 0.06147629129241838,
        "feature": 2,
        "threshold": 48.5,
        "left": 39,
        "right": 40
      },
      {
        "value": -1.466337068793427
      },
      {
        "value": 0.18879407129957215
      },
      {
        "value": -0.08019350731144077,
        "feature": 5,
        "threshold": 0.5,
        "left": 42,
        "right": 45
      },
      {
        "value": -0.16496085743871974,
        "feature": 1,
        "threshold": 449,
        "left": 43,
        "right": 44
      },
      {
        "value": 0.024243611609992853
      },
      {
        "value": -0.35301863273562195
      },
      {
        "value": 0.46663900625473137,
        "feature": 0,
        "threshold": 8.5,
        "left": 46,
        "right": 47
      },
      {
        "value": 2.3978952727983707
      },
      {
        "value": 0.25671984684781407
      },
      {
        "value": 0.705687770767896,
        "feature": 2,
        "threshold": 60.5,
        "left": 49,
        "right": 56
      },
      {
        "value": 0.038611104218591,
        "feature": 2,
        "threshold": 59.5,
        "left": 50,
        "right": 53
      },
      {
        "value": 0.17483059414661312,
        "feature": 5,
        "threshold": 1.5,
        "left": 51,
        "right": 52
      },
      {
        "value": 0.11375888535665796
      },
      {
        "value": 1.9459101490553132
      },
      {
        "value": -1.712782337713122,
        "feature": 1,
        "threshold": 286.5,
        "left": 54,
        "right": 55
      },
      {
        "value": 0
      },
      {
        "value": -2.3978952727983707
      },
      {
        "value": 1.1613669021431254,
        "feature": 0,
        "threshold": 58.5,
        "left": 57,
        "right": 60
      },
      {
        "value": 0.7053482118614834,
        "feature": 0,
        "threshold": 5,
        "left": 58,
        "right": 59
      },
      {
        "value": 1.9459101490553132
      },
      {
        "value": 0.5728610146854434
      },
      {
        "value": 3.018014426861239,
        "feature": 1,
        "threshold": 286.5,
        "left": 61,
        "right": 62
      },
      {
        "value": 0.7884573603642703
      },
      {
        "value": 3.7612001156935624
      }
    ]
  ],
  "metrics": {
    "accuracy": 0.9484,
    "precision": 0.34663865546218486,
    "recall": 0.44594594594594594,
    "auc": 0.8192472846678455,
    "alwaysStayAccuracy": 0.963
  },
  "sample": {
    "customerId": "EXAMPLE-1042",
    "plan": "Standard",
    "tenure_months": 8,
    "monthly_fee": 599,
    "days_since_activity": 34,
    "usage_trend": "Stopped using",
    "support_tickets": 2,
    "payment_status": "Paid late"
  }
};
